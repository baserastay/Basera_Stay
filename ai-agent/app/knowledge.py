"""Knowledge base: property records -> small chunks -> hybrid search (BM25 + embeddings, joined by Reciprocal Rank Fusion).

There are some 20 chunks per property, so search runs in memory: exact, and well under a millisecond. Vectors are kept in
a plain real[] column. (pgvector starts to pay off at tens of thousands of chunks.)
"""
import logging
import math
import re
import threading
from collections import Counter

from . import db, llm
from .config import settings

log = logging.getLogger("agent.knowledge")

# One meaning, many words (English, Hinglish, a little Hindi). Both chunks and questions are reduced to these.
CONCEPTS: dict[str, str] = {
    "pool": "pool pools swimming swim swiming taalab पूल",
    "music": "music speaker speakers jbl sound gaana gaane gana loud म्यूजिक",
    "dj": "dj",
    "party": "party parties partying celebration celebrations bachelor bachelorette birthday bday anniversary पार्टी",
    "pets": "pet pets dog dogs cat kutta puppy",
    "parking": "parking park gaadi gadi gaadiyan car cars पार्किंग",
    "ac": "ac acs conditioning conditioner aircon",
    "wifi": "wifi wi-fi internet",
    "kitchen": "kitchen rasoi cook cooking gas stove microwave",
    "bbq": "bbq barbecue barbeque grill",
    "bonfire": "bonfire bornfire campfire",
    "decoration": "decoration decorations decor decorate sajawat",
    "checkin": "checkin check-in checkout check-out timing timings",
    "bathroom": "bathroom bathrooms washroom washrooms toilet toilets",
    "bedroom": "bedroom bedrooms bhk kamra kamre rooms room",
    "bed": "bed beds mattress mattresses gadda gadde sleeping",
    "alcohol": "alcohol daru daaru sharab liquor beer drinks drinking wine whiskey",
    "smoking": "smoking smoke cigarette hookah",
    "garden": "garden lawn lawns",
    "games": "games game cricket football badminton ludo uno indoor-games",
    "caretaker": "caretaker guard security",
    "tv": "tv television",
    "food": "food khana breakfast lunch dinner nashta meals room-service",
    "id": "id aadhaar aadhar proof",
    "private": "private privacy shared sharing",
    "couple": "couple couples unmarried",
    "geyser": "geyser geysers hot",
    "lift": "lift elevator",
    "power": "power backup generator inverter",
    "stairs": "stairs stair staircase seedhi seedhiyan sidhi upstairs floor",
    "towel": "towel towels linen",
    "fridge": "fridge refrigerator",
    "capacity": "capacity occupancy accommodate accommodates guests people log logo logon",
    "location": "location address kahan kaha map directions pata",
    "size": "size dimension dimensions depth gehra gehrai ft feet",
    "photos": "photo photos pic pics picture pictures image images video videos tasveer",
}
WORD = {w: c for c, ws in CONCEPTS.items() for w in ws.split()}
STOP = set("""a an the is are of in on at to for and or with by from it its this that there do does can could will would you your we our i me my
hai hain he h ho hoga hogi kya ka ki ke ko se me mein main mai isme isme usme iska uska yaha yahan waha wahan aur bhi toh to nahi na kitna kitni kitne
milega milegi milta milti mil sakte sakta sakti kar karne karna chahiye please pls ji sir madam bhai bro hello hi hey any available allowed allow
batao bataiye bata do dijiye about tell what how much many which when where wala wali vala property farm farmhouse place stay hum log koi""".split())
STOP -= {"log"}


def words(text: str) -> list[str]:
    text = re.sub(r"wi[\s-]fi", "wifi", text.lower())
    text = re.sub(r"check[\s-]?(in|out)", r"check\1", text)
    text = re.sub(r"\bd\.?j\.?\b", "dj", text).replace("a.c.", "ac")
    text = re.sub(r"\bkh?aa?na (?:khud |hum )?(?:bana|paka)\w*", "cook", text)  # cooking oneself, not a meal
    out = []
    for w in re.findall(r"[a-z0-9]+|[\u0900-\u097f]+", text):
        if w in WORD:
            out.append(WORD[w])
        elif w not in STOP and len(w) > 1:
            out.append(w[:-1] if len(w) > 4 and w.endswith("s") else w)
    return out


def own_words(text: str) -> list[str]:
    """The customer's own words for a thing: "speaker", not just "music"."""
    return [w for w in re.findall(r"\w+", text.lower()) if len(w) > 3 and any(x in CONCEPTS for x in words(w))]


def concepts(text: str) -> set[str]:
    return {w for w in words(text) if w in CONCEPTS}


def clean(text: str) -> str:
    """Emojis, ** and # out; readable in WhatsApp too"""
    text = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u200D\u2B00-\u2BFF]", "", text or "")
    return re.sub(r"\s+", " ", re.sub(r"\*\*|^#+\s*|^Q:\s*", "", text)).strip(" -")


def _split(text: str, size: int = 350) -> list[str]:
    """Paragraphs, then whole sentences, up to `size` letters"""
    out: list[str] = []
    for para in re.split(r"\n\s*\n", text or ""):
        cur = ""
        for s in re.split(r"(?<=[.!?])\s+|\n", para):
            s = clean(s)
            if cur and len(cur) + len(s) > size:
                out.append(cur)
                cur = ""
            cur = f"{cur} {s}".strip()
        if cur:
            out.append(cur)
    return out


def documents(p, cfg, g) -> list[dict]:
    """The chunks of one property. Internal and hidden fields never become a chunk, so they cannot be found or told."""
    from .policy import visibility_of
    raw, docs = p.raw, []

    def add(field, category, text, vis=None):
        vis = vis or visibility_of(field, cfg, g)
        if text and vis in ("public", "restricted") and not (field and text in cfg.skip):
            docs.append({"category": category, "source": f"site:{field}", "text": text, "visibility": vis})

    n = lambda k: int(raw.get(k) or 0)
    if p.kind != "hotel":
        if n("bedrooms"):
            add("bedrooms", "bedroom", f"{n('bedrooms')} bedroom{'s' * (n('bedrooms') > 1)}")
        if n("bathrooms"):
            add("bathrooms", "bathroom", f"{n('bathrooms')} bathroom{'s' * (n('bathrooms') > 1)}")
        if n("beds"):
            add("beds", "bed", f"{n('beds')} bed{'s' * (n('beds') > 1)}")
    if p.capacity:
        add("guests", "capacity", f"Capacity: up to {p.capacity} guests" + (" per room" if p.kind == "hotel" else ""))
    if raw.get("showPool") and not any("pool" in words(a) for a in raw.get("amenities") or []):  # else the amenity says more
        add("pool", "pool", raw.get("poolLabel") or "Swimming Pool")
    if raw.get("location"):
        add("location", "location", f"Location: {raw['location']}")
    if raw.get("directionsUrl") or raw.get("mapUrl"):
        add("map", "location", f"Google Maps location: {raw.get('directionsUrl') or raw['mapUrl']}")
    for a in raw.get("amenities") or []:
        add("amenities", "amenity", clean(a))
    for r in raw.get("houseRules") or []:
        # its guest number is already in "Capacity"
        if not re.search(r"maximum of [\d\s-]+guests", r, re.I):
            add("houseRules", "rule", clean(r))
    for f in raw.get("faqs") or []:
        q, a = clean(f.get("question", "")), clean(f.get("answer", ""))
        # Occupancy FAQs disagree with the "Guests" field and the rules: only the checked number is told
        if q and a and not re.search(r"occupancy|how many guests", q, re.I):
            add("faqs", "faq", f"{q} {a}")
    for part in _split(raw.get("description")):
        add("description", "description", part)
    price_ok = visibility_of("price", cfg, g)
    for r in p.rooms:
        add("roomTypes", "room", f"{r['name']} room" + (f", up to {r['guests']} guests" if r.get("guests") else "") + (f". {clean(r['features'])}" if r.get("features") else ""))
        if r.get("price"):
            add("price", "price", f"{r['name']} room: from ₹{int(r['price']):,} per night", price_ok)
    if raw.get("price"):
        add("price", "price", f"Price: {raw['price']} per night", price_ok)
    for f in cfg.facts:
        add("", "fact", f"{f.label}: {f.value}", f.visibility)
    seen, out = set(), []
    for d in docs:
        if d["text"].lower() not in seen:
            seen.add(d["text"].lower())
            out.append(d)
    return out


def replace(c, p, docs: list[dict], version: int) -> None:
    old = {r["text"]: r["embedding"] for r in c.execute("SELECT text, embedding FROM chunks WHERE property_id = %s", (p.id,)).fetchall()}
    c.execute("DELETE FROM chunks WHERE property_id = %s", (p.id,))
    for d in docs:  # an unchanged text keeps its vector: nothing is paid for twice
        c.execute("""INSERT INTO chunks (property_id, property_name, category, source, text, visibility, version, embedding)
                     VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                  (p.id, p.name, d["category"], d["source"], d["text"], d["visibility"], version, old.get(d["text"])))


def embed_missing() -> int:
    if not llm.embed_key():
        return 0
    todo = db.rows("SELECT id, property_name, text FROM chunks WHERE embedding IS NULL ORDER BY id LIMIT 500")
    done = 0
    for i in range(0, len(todo), 100):
        part = todo[i:i + 100]
        vecs = llm.embed([f"{r['property_name']}: {r['text']}" for r in part])
        if not vecs:
            break
        with db.tx() as c:
            for r, v in zip(part, vecs):
                c.execute("UPDATE chunks SET embedding = %s WHERE id = %s", (v, r["id"]))
        done += len(part)
    if done:
        reset()
    return done


_index: list[dict] | None = None
_ilock = threading.Lock()


def reset() -> None:
    global _index
    _index = None


def _load() -> list[dict]:
    global _index
    with _ilock:
        if _index is None:
            _index = [{**r, "words": Counter(words(r["text"]) + [r["category"]] * (r["category"] in CONCEPTS))} for r in db.rows(
                "SELECT id, property_id, property_name, category, source, text, visibility, version, embedding, updated_at FROM chunks ORDER BY id")]
        return _index


def _bm25(q: list[str], docs: list[dict]) -> dict[int, float]:
    n, avg = len(docs), sum(sum(d["words"].values()) for d in docs) / max(1, len(docs))
    df = Counter(w for d in docs for w in d["words"] if w in q)
    out = {}
    for d in docs:
        size, s = sum(d["words"].values()), 0.0
        for w in set(q):
            f = d["words"].get(w, 0)
            if f:
                s += math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5)) * f * 2.5 / (f + 1.5 * (0.25 + 0.75 * size / avg))
        if s:
            out[d["id"]] = s
    return out


def _cos(a, b) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    return dot / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)) or 1)


MIN_COS = 0.35
_reranker = None


def _rerank(q: str, hits: list[dict]) -> list[dict]:
    global _reranker
    if not settings.rerank_model or len(hits) < 2:
        return hits
    try:
        if _reranker is None:
            from fastembed.rerank.cross_encoder import TextCrossEncoder
            _reranker = TextCrossEncoder(settings.rerank_model)
        for h, s in zip(hits, _reranker.rerank(q, [h["text"] for h in hits])):
            h["rerank"] = round(float(s), 4)
        return sorted(hits, key=lambda h: -h["rerank"])
    except Exception as e:  # optional extra: search goes on without it
        log.warning("Reranker not used: %s", e)
        return hits


def search(question: str, property_id: str, k: int = 4) -> list[dict]:
    """Best chunks of ONE property, restricted ones included (marked). Empty = the website does not say it."""
    docs = [d for d in _load() if d["property_id"] == property_id]
    q = words(question)
    if not docs or not q:
        return []
    asked = [w for w in q if w in CONCEPTS]
    # "Pool ka size": the thing (pool) must be in the chunk; "size" and "capacity" only describe it
    things = [w for w in asked if w not in ("size", "capacity", "photos")] or asked
    bm = _bm25(q, docs)
    if things:
        by = {d["id"]: d for d in docs}
        bm = {i: s for i, s in bm.items() if any(t in by[i]["words"] for t in things)}
    # the customer's own word first: "speaker" -> the speakers, then the other facts about music
    own = own_words(question)
    text = {d["id"]: d["text"].lower() for d in docs}
    bm = {i: s + sum(w in text[i] for w in own) for i, s in bm.items()}
    ranks = [sorted(bm, key=lambda i: -bm[i])]
    cos: dict[int, float] = {}
    if llm.embed_key() and any(d["embedding"] for d in docs) and (v := llm.embed([question])):
        cos = {d["id"]: _cos(v[0], d["embedding"]) for d in docs if d["embedding"]}
        cos = {i: s for i, s in cos.items() if s >= MIN_COS}
        ranks.append(sorted(cos, key=lambda i: -cos[i]))
    fused: Counter = Counter()
    for r in ranks:
        for pos, i in enumerate(r):
            fused[i] += 1 / (60 + pos)
    by = {d["id"]: d for d in docs}
    hits = [{"id": i, **{f: by[i][f] for f in ("property_id", "property_name", "category", "source", "text", "visibility", "version")},
             "updated_at": by[i]["updated_at"].isoformat(), "bm25": round(bm.get(i, 0), 3), "cosine": round(cos.get(i, 0), 3), "rrf": round(s, 5),
             # "Speaker aur DJ milega?" with nothing about a DJ: the answer must say so
             "covers": sorted(set(things) & set(by[i]["words"]))} for i, s in fused.most_common(10)]
    return _rerank(question, hits)[:k]
