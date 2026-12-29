"""The sales agent: one LangGraph graph used by the website chat and WhatsApp.

understand -> route -> discovery | knowledge | stay (availability + price) | negotiation | booking | human | smalltalk -> respond

Every decision (what is free, what it costs, how low to go, what is filed) is made by code in these nodes. The model helps to
read the message and writes the reply (talk.py); it has no tools, never sees an internal number, and guard.py checks it.
"""
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from . import availability, booking, db, knowledge, llm, negotiation, nlu, policy, pricing, site, talk
from .config import settings
from .nlu import Heard, today

log = logging.getLogger("agent")
KINDS = {"farmhouse": "farmhouse", "airbnb": "apartment", "hotel": "hotel"}


@dataclass
class Turn:
    conv: str
    channel: str
    text: str
    payload: str
    s: dict  # what we know about this customer's search; saved after the turn
    approved: list[str] = field(default_factory=list)
    props: dict = field(default_factory=dict)
    g: policy.GlobalConfig = field(default_factory=policy.GlobalConfig)
    h: Heard = field(default_factory=Heard)
    parts: list[str] = field(default_factory=list)
    cards: list[dict] = field(default_factory=list)
    images: list[str] = field(default_factory=list)
    quick: list[dict] = field(default_factory=list)
    ask: str = ""        # "dates" / "guests": the website shows a picker
    facts: list[str] = field(default_factory=list)
    chunks: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)  # found on the way: "Hero Farm is booked on these dates"
    next: str = ""       # the detail still needed, for the model: it may leave the question out
    fixed: bool = False  # said exactly as written: names and phone numbers, what was filed, details that need approval
    hint: bool = False   # the question at the end is only a nudge after an answer
    unsure: bool = False  # the search found nothing: the model may still know it from the facts
    on_step: object = None  # called with the name of each node as it starts
    attention: str = ""
    steps: list[dict] = field(default_factory=list)
    reply: str = ""

    def say(self, hi: str, en: str) -> None:
        self.parts.append(en if self.s.get("lang") == "en" else hi)

    def button(self, hi: str, en: str, payload: str) -> None:
        self.quick.append({"label": en if self.s.get("lang") == "en" else hi, "payload": payload})

    def cfg(self, pid: str) -> policy.PropertyConfig:
        if pid not in (c := self.__dict__.setdefault("_cfg", {})):
            c[pid] = policy.property_config(pid)
        return c[pid]

    def seen(self, pid: str, name: str) -> bool:
        return policy.visibility_of(name, self.cfg(pid), self.g) == "public"

    @property
    def prop(self):
        return self.props.get(self.s.get("property_id"))

    @property
    def stay(self) -> tuple[date | None, date | None]:
        return tuple(date.fromisoformat(self.s[k]) if self.s.get(k) else None for k in ("check_in", "check_out"))


class G(TypedDict):
    t: Turn


rs = lambda n: f"₹{n:,}"


def day(d: date) -> str:
    return f"{d.day} {d:%b %Y}"


def span(a: date, b: date) -> str:
    return f"{a.day} {a:%b}" + (f" {a.year}" if a.year != b.year else "") + f" – {day(b)}"


# ---------------------------------------------------------------- understand

def from_payload(p: str, t: Turn) -> Heard | None:
    """A tapped button. Values are checked like typed text: a payload can be made up by anyone."""
    k, _, v = p.partition(":")
    h = Heard(sure=True)
    if k == "loc" and (v == "any" or v in _places(t)):
        h.intent, h.location = "discover", v
    elif k == "guests" and v.isdigit() and 0 < int(v) <= 500:
        h.intent, h.guests = "discover", int(v)
    elif k == "nights" and v.isdigit() and 0 < int(v) <= availability.MAX_NIGHTS:
        h.intent, h.nights = "discover", int(v)
    elif k == "prop" and v in t.props:
        h.intent, h.property_id = "select", v
    elif k == "room" and t.prop and any(r["name"] == v for r in t.prop.rooms):
        h.intent, h.room = "select", v
    elif k == "dates" and (m := re.fullmatch(r"(\d{4}-\d\d-\d\d):(\d{4}-\d\d-\d\d)", v)):
        try:
            h.intent, h.check_in, h.check_out = "discover", date.fromisoformat(m[1]), date.fromisoformat(m[2])
        except ValueError:
            return None
    elif k in ("book", "human", "restart") and not v:
        h.intent = k
    elif k in ("more", "special") and not v:
        h.intent = "discover" if k == "more" else "human"
    elif k == "about" and v in t.props:
        h.intent, h.property_id = "question", v
    else:
        return None
    return h


def _places(t: Turn) -> set[str]:
    return {w for p in t.props.values() for w in p.places}


def understand(x: G) -> G:
    t, s = x["t"], x["t"].s
    t.g = policy.global_config()
    t.props = site.properties()
    if s.get("property_id") and s["property_id"] not in t.props:  # unpublished since
        for k in ("property_id", "room", "quote_id"):
            s.pop(k, None)
    h = from_payload(t.payload, t) if t.payload else None
    if h is None:
        if (en := nlu.english(t.text)) is not None:
            s["lang"] = "en" if en else "hi"
        h = nlu.understand(t.text, s, t.props, _places(t))
        if re.search(r"\b(other options?|aur options?|dusre options?|another (?:one|property)|koi aur|more options?|aur dikhao)\b", t.text.lower()):
            t.payload = "more"
            h.intent = "discover"
    t.h = h
    if not s.get("met"):
        s["met"] = True
        if t.channel == "whatsapp" and h.intent not in ("greeting", "restart"):  # the website chat opens with it
            t.parts.append(welcome(t))
    _remember(t)
    return x


def welcome(t: Turn) -> str:
    return t.g.welcome or ("Hello! Welcome to Basera Stay's 🙏" if t.s.get("lang") == "en" else "Namaste! Basera Stay's mein aapka swagat hai 🙏")


def _remember(t: Turn) -> None:
    s, h = t.s, t.h
    if h.intent == "restart":
        for k in list(s):
            if k not in ("lang", "name", "phone", "sent", "met"):
                del s[k]
        return
    if t.payload == "more":
        for k in ("property_id", "room", "quote_id", "goal"):
            s.pop(k, None)
    if h.name:
        s["name"] = h.name[:100]
    if h.phone:
        s["phone"] = h.phone
    if h.intent in ("book", "price", "availability") and not t.prop and not h.property_id and h.location in (None, s.get("location")) and s.get("topic") in t.props:
        s["property_id"] = s["topic"]  # "ok book it": the one just talked about
    if h.intent == "select" or h.location or h.kind:
        s.pop("topic", None)
    if h.property_id and h.property_id != s.get("property_id") and h.intent != "question":
        s["property_id"] = h.property_id
        for k in ("room", "quote_id", "goal"):
            s.pop(k, None)
    p = t.prop
    if h.location:
        s["location"] = h.location
        if p and not h.property_id and h.location != "any" and h.location not in p.places:
            s.pop("property_id"), s.pop("quote_id", None), s.pop("room", None)
    if h.kind and not h.property_id:
        s["kind"] = h.kind
        if t.prop and t.prop.kind != h.kind:
            s.pop("property_id"), s.pop("quote_id", None), s.pop("room", None)
    if h.guests and h.guests <= 1000 and h.guests != s.get("guests"):
        s["guests"] = h.guests
        s.pop("quote_id", None)
    if h.room and t.prop:
        if h.room != s.get("room"):
            s.pop("quote_id", None)
        s["room"] = h.room
    if h.budget:
        s["budget"] = h.budget
    if h.features:
        s["features"] = sorted({*s.get("features", []), *h.features})
    old = (s.get("check_in"), s.get("check_out"))
    if h.check_in and not h.check_out and not h.nights and s.get("awaiting") == "nights" and s.get("check_in") and str(h.check_in) > s["check_in"]:
        s["check_out"] = str(h.check_in)  # "2 January" as the answer to "until when?"
    elif h.check_in:
        s["check_in"] = str(h.check_in)
        out = h.check_out or (h.check_in + timedelta(h.nights) if h.nights and h.nights <= 366 else None)
        s["check_out"] = str(out) if out else None
    elif h.nights and s.get("check_in") and h.nights <= 366:
        s["check_out"] = str(date.fromisoformat(s["check_in"]) + timedelta(h.nights))
    if (s.get("check_in"), s.get("check_out")) != old:
        s.pop("quote_id", None)
    if h.haggle and h.intent in ("price", "negotiate") and not s.get("quote_id"):
        t.say("Rate dates aur guests par depend karta hai, isliye kam rate ka promise main yahan nahi kar sakta.", "The rate depends on the dates and the number of guests, so I cannot promise a lower price here.")


def route(x: G) -> str:
    t, i = x["t"], x["t"].h.intent
    s = t.s
    if t.payload == "special":
        s["goal"] = "special"
        return "human"
    if i == "human":
        s["goal"] = "human"
        return "human"
    if i == "book":
        s["goal"] = "book"
        return "booking"
    if i == "negotiate" and s.get("quote_id"):
        return "negotiation"
    if i == "question":
        return "knowledge"
    if i == "details" and s.get("goal") in ("human", "special", "rate"):
        return "human"
    if i == "details" and s.get("goal") == "book":
        return "booking"
    if i in ("greeting", "thanks", "restart", "details", "other"):
        if s.get("awaiting") in ("name", "phone") and s.get("goal") and i == "other" and not t.h.no:
            return "booking" if s["goal"] == "book" else "human"
        return "smalltalk"
    return "stay" if t.prop else "discovery"


# ---------------------------------------------------------------- discovery

def has(t: Turn, p, feature: str) -> bool | None:
    """True / False / None = the website does not say"""
    if feature == "pool" and p.raw.get("showPool"):
        return True
    found = None
    for d in knowledge._load():
        if d["property_id"] == p.id and d["visibility"] == "public" and feature in d["words"]:
            if re.search(r"\bno\b|\bnot\b|n't", d["text"].lower()) and d["category"] in ("rule", "faq", "fact") and "No Restrictions" not in d["text"] and not re.match(r"music limit: no", d["text"].lower()):
                return False
            found = True
    return found


def matches(t: Turn) -> list[tuple[float, object, list[str], str]]:
    """Suitable properties, best first: (score, property, why it fits, availability)"""
    s, out = t.s, []
    en = s.get("lang") == "en"
    guests, (a, b) = s.get("guests"), t.stay
    for p in t.props.values():
        cfg = t.cfg(p.id)
        if not cfg.recommend or (s.get("kind") and p.kind != s["kind"]) or (s.get("location") not in (None, "any") and s["location"] not in p.places):
            continue
        why, score = [], 0.0
        if guests:
            cap = min(x for x in (p.capacity, cfg.max_group, 10 ** 6) if x)
            if p.kind == "hotel":
                each, total = p.capacity or 2, sum(r.get("count") or 0 for r in p.rooms)
                if total and guests > each * total or cfg.max_group and guests > cfg.max_group:
                    continue
                n = -(-guests // each)
                why.append(f"{n} room{'s' * (n > 1)} for {guests} guests" if en else f"{guests} guests ke liye {n} room{'s' * (n > 1)}")
                score -= n
            else:
                if guests > cap:
                    continue
                if cap < 10 ** 6:
                    why.append(f"fits {guests} guests (up to {cap})" if en else f"{guests} guests ke liye sahi (max {cap})")
                    score += 3 * guests / cap  # not far too big
        wished = [(f, has(t, p, f)) for f in s.get("features", [])]
        if any(v is False for _, v in wished) or any(f == "pool" and v is None for f, v in wished):
            continue
        good = [f for f, v in wished if v]
        if good:
            why.append(("has " if en else "") + ", ".join(good) + ("" if en else " hai"))
        score += 2 * len(good) - sum(v is None for _, v in wished)
        state = ""
        if a and b and not availability.problem(a, b):
            state = availability.check(p, a, b, conversation=t.conv)
            if state == "taken":
                t.notes.append(f"{p.name} is booked on {span(a, b)}, so it is not offered.")
                continue
            if s.get("budget") and guests and p.kind != "hotel":
                try:
                    if pricing.floor_of((q := pricing.calculate(p, cfg, t.g, a, b, guests)).total, (b - a).days, 1, q.negotiable, cfg) > s["budget"]:
                        score -= 5
                except (pricing.NoPrice, pricing.MinNights):
                    pass
        out.append((score, p, why, state))
    if (guests or 0) > 6 and s.get("kind") != "hotel" and any(m[1].kind != "hotel" for m in out):
        out = [m for m in out if m[1].kind != "hotel"]  # a group wants one house, not half a dozen hotel rooms
    order = {pid: i for i, pid in enumerate(t.props)}  # equal: the admin's own order
    return sorted(out, key=lambda m: (-m[0], order[m[1].id]))


def card(t: Turn, p, why=(), state: str = "") -> dict:
    raw, ok = p.raw, lambda f: t.seen(p.id, f)
    n = lambda k: int(raw.get(k) or 0) if p.kind != "hotel" and ok(k) else 0
    img = (raw.get("coverImage") or next(iter(raw.get("images") or []), "")) if ok("images") else ""
    short = []
    for w, label in [("pool", "Pool"), ("music", "Music system"), ("bonfire", "Bonfire"), ("bbq", "BBQ"), ("parking", "Parking"), ("wifi", "Wi-Fi"), ("ac", "AC"), ("kitchen", "Kitchen"), ("food", "Breakfast / room service")]:
        if has(t, p, w):
            short.append(label)
    return {"id": p.id, "name": p.name, "location": raw.get("location", "") if ok("location") else "", "image": site.media(img) if img else "",
            "bedrooms": n("bedrooms"), "guests": p.capacity if ok("guests") else None, "per_room": p.kind == "hotel", "amenities": short[:5],
            "highlight": t.cfg(p.id).highlight, "why": list(why), "available": state == "free", "url": site.page_url(p)}


def ask_location(t: Turn, places: list[str]) -> None:
    t.s["awaiting"] = "location"
    kind = KINDS.get(t.s.get("kind"), "property")
    t.next = "which location (" + ", ".join(w.title() for w in places) + ")"
    t.say(f"Aapko kis location mein {kind} chahiye?", f"Which location would you prefer for the {kind}?")
    for w in places:
        t.quick.append({"label": w.title(), "payload": f"loc:{w}"})
    t.button("Koi bhi", "Any", "loc:any")


def ask_guests(t: Turn) -> None:
    t.s["awaiting"], t.next = "guests", "how many guests"
    t.say("Kitne guests honge?", "How many guests will there be?")
    t.ask = "guests"
    if t.channel == "whatsapp":
        return
    for n in (2, 5, 10, 15, 20):
        t.quick.append({"label": str(n), "payload": f"guests:{n}"})


def ask_dates(t: Turn) -> None:
    t.s["awaiting"], t.next = "dates", "check-in and check-out dates"
    t.say("Kis date ke liye chahiye? Check-in aur check-out bata dijiye.", "Which dates? Please tell me check-in and check-out.")
    t.ask = "dates"


def discovery(x: G) -> G:
    t, s = x["t"], x["t"].s
    if t.prop:
        return stay(x)
    here = [p for p in t.props.values() if t.cfg(p.id).recommend and (not s.get("kind") or p.kind == s["kind"])]
    if not here:
        if s.get("kind"):
            t.say(f"Abhi hamare paas {KINDS[s['kind']]} available nahi hai, lekin dusre options hain.", f"We do not have a {KINDS[s['kind']]} right now, but there are other options.")
            s.pop("kind")
            here = [p for p in t.props.values() if t.cfg(p.id).recommend]
        if not here:
            t.say("Abhi koi property live nahi hai. Kya main team se call karwa doon?", "No property is live right now. Shall I ask our team to call you?")
            t.button("Team se baat", "Talk to the team", "human")
            return x
    places = sorted(sorted({w for p in here for w in p.places}), key=lambda w: -sum(w in p.places for p in here))
    if s.get("location") not in (None, "any") and s["location"] not in places:
        t.say(f"{s['location'].title()} mein {KINDS.get(s.get('kind'), 'property')} nahi hai, lekin yahan options hain:", f"There is no {KINDS.get(s.get('kind'), 'property')} in {s['location'].title()}, but we have options here:")
        s.pop("location")
        ask_location(t, places)
        return x
    if not s.get("location") and len(places) > 1:
        ask_location(t, places)
        return x
    if not s.get("guests"):
        n = sum(s.get("location") in (None, "any") or s["location"] in p.places for p in here)
        if s.get("location"):
            kind = KINDS.get(s.get("kind"), "property")
            where = "" if s["location"] == "any" else s["location"].title()
            t.say(f"Great! {where + ' mein h' if where else 'H'}amare paas {n} {kind} option{'s' * (n > 1)} hai{'n' * (n > 1)}.", f"Great! We have {n} {kind} option{'s' * (n > 1)}{' in ' + where if where else ''}.")
        ask_guests(t)
        return x
    a, b = t.stay
    if t.h.intent in ("price", "availability") and a and b and not availability.problem(a, b):
        found = matches(t)
        found = [m for m in found if m[1].id in s.get("shown", [])] or found
        if len(found) == 1 and found[0][1].kind != "hotel":
            s["property_id"] = found[0][1].id
            return stay(x)
    shortlist(t)
    return x


def shortlist(t: Turn) -> None:
    s = t.s
    a, b = t.stay
    if a and b and (bad := availability.problem(a, b)):
        bad_dates(t, bad)
        return
    found = matches(t)[:4]
    if not found:
        t.say("In requirements par abhi koi property match nahi ho rahi.", "Nothing matches all of these requirements right now.")
        for drop, hi, en in (("features", "Agar facilities thodi flexible hon, to ye options hain:", "If the facilities are flexible, these would work:"),
                             ("location", "Dusri location mein ye options hain:", "In other locations these would work:"),
                             ("kind", "Dusre type ki property mein ye options hain:", "Among other kinds of property these would work:"),
                             ("dates", "In dates par sab booked hai. Dusri dates par ye options hain:", "All are taken on these dates. On other dates these would work:")):
            keep = {k: s.get(k) for k in ("features", "location", "kind", "check_in", "check_out")}
            for k in (("check_in", "check_out") if drop == "dates" else (drop,)):
                s.pop(k, None)
            found = matches(t)[:3]
            s.update({k: v for k, v in keep.items() if v})
            if found:
                t.say(hi, en)
                break
        else:
            t.say("Kya main team se confirm karwa doon?", "Shall I check with our team?")
            t.button("Team se baat", "Talk to the team", "human")
            return
        found = [(sc, p, w, "") for sc, p, w, _ in found]
    else:
        when = f" ({span(a, b)})" if a and b else ""
        n = len(found)
        t.say(f"{s['guests']} guests ke liye ye {'option' if n == 1 else f'{n} options'} best rahe{'ga' if n == 1 else 'nge'}{when}:", f"For {s['guests']} guests {'this is the best option' if n == 1 else f'these {n} options fit best'}{when}:")
    t.cards = [card(t, p, w, st) for _, p, w, st in found]
    s["shown"], s["awaiting"] = [p.id for _, p, _, _ in found], "property"
    t.say("Kaunsi property pasand aayi? Select karein, main dates aur rate check kar deta hoon." if len(found) > 1 else "Pasand aayi? Select karein, main dates aur rate check kar deta hoon.",
          "Which one do you like? Select it and I will check dates and price.")


# ---------------------------------------------------------------- stay: availability + price

def bad_dates(t: Turn, bad: str) -> None:
    t.s["check_out"] = None
    if bad != "long":
        t.s["check_in"] = None
    msg = {"past": ("Ye date nikal chuki hai.", "That date is in the past."), "order": ("Check-out date check-in ke baad honi chahiye.", "Check-out must be after check-in."),
           "far": ("Itni aage ki booking abhi open nahi hai.", "Bookings are not open that far ahead."),
           "long": (f"Chat par {availability.MAX_NIGHTS} raat tak ki booking hoti hai. Lambe stay ke liye team se baat karwa sakta hoon.", f"In chat I can handle up to {availability.MAX_NIGHTS} nights. For longer stays our team can help.")}[bad]
    t.say(*msg)
    if bad == "long":
        t.s["check_in"] = None
        t.button("Team se baat", "Talk to the team", "human")
    ask_dates(t)


def stay(x: G) -> G:
    t, s, p = x["t"], x["t"].s, x["t"].prop
    if not p:
        return discovery(x)
    cfg = t.cfg(p.id)
    s["awaiting"] = None
    if t.h.intent == "select" and not s.get("check_in"):
        t.say(f"{p.name}, badhiya choice!", f"{p.name}, great choice!")
        t.cards = [card(t, p)] if p.id not in s.get("shown", []) else []
    if s.get("guests") and p.kind != "hotel":
        cap = min(x for x in (p.capacity, cfg.max_group, 10 ** 6) if x)
        if s["guests"] > cap:
            t.say(f"{p.name} mein maximum {cap} guests allowed hain, isliye {s['guests']} guests ke liye ye sahi nahi rahegi.", f"{p.name} takes at most {cap} guests, so it does not fit {s['guests']}.")
            s.setdefault("kind", p.kind)  # chose a farmhouse: look among farmhouses first
            for k in ("property_id", "quote_id"):
                s.pop(k, None)
            shortlist(t)
            return x
    if p.kind == "hotel" and p.rooms and not s.get("room"):
        if len(p.rooms) == 1:
            s["room"] = p.rooms[0]["name"]
        else:
            s["awaiting"] = "room"
            t.say("Kaunsa room chahiye?", "Which room would you like?")
            t.quick = [{"label": r["name"], "payload": f"room:{r['name']}"} for r in p.rooms[:10]]
            return x
    a, b = t.stay
    if not a:
        if t.h.intent == "price" and not t.h.haggle:
            t.say("Rate dates aur guests par depend karta hai.", "The price depends on dates and guests.")
        ask_dates(t)
        return x
    if not b:
        if bad := availability.problem(a, a + timedelta(1)):
            bad_dates(t, bad)
            return x
        s["awaiting"] = "nights"
        t.say(f"{day(a)} se kitni raat rukenge?", f"How many nights from {day(a)}?")
        for n in (1, 2, 3):
            t.button(f"{n} raat", f"{n} night{'s' * (n > 1)}", f"nights:{n}")
        return x
    if bad := availability.problem(a, b):
        bad_dates(t, bad)
        return x
    if not s.get("guests"):
        ask_guests(t)
        return x
    rooms = availability.rooms_needed(p, s["guests"], s.get("room", "")) if p.kind == "hotel" else 1
    try:
        p = site.fetch().get(p.id) or p  # availability is only told from a fresh copy
    except site.SiteDown:
        t.say("Live calendar abhi khul nahi raha, isliye availability main pakka nahi bata sakta. Team se confirm karwa doon?", "I cannot reach the live calendar right now, so I cannot confirm availability. Shall I ask the team?")
        t.button("Team se confirm", "Ask the team", "human")
        return x
    t.steps.append({"tool": "availability.check", "args": {"property": p.id, "from": str(a), "to": str(b), "rooms": rooms}})
    free = availability.check(p, a, b, room=s.get("room", ""), rooms=rooms, conversation=t.conv)
    t.steps[-1]["result"] = free
    if free == "taken":
        taken(t, p, a, b, rooms)
        return x
    label = p.name + (f" ({rooms} x {s['room']})" if s.get("room") else "")
    try:
        q = booking.quote(t.conv, p, cfg, t.g, a, b, s["guests"], s.get("room", ""), rooms)
    except pricing.MinNights as e:
        why = f" ({e.name})" if e.name else ""
        s["check_out"], s["awaiting"] = None, "nights"
        t.say(f"In dates{why} par kam se kam {e.nights} raat ki booking hoti hai. {day(a)} se {e.nights} raat dekh loon?", f"These dates{why} need at least {e.nights} nights. Shall I check {e.nights} nights from {day(a)}?")
        t.button(f"{e.nights} raat", f"{e.nights} nights", f"nights:{e.nights}")
        return x
    except pricing.NoPrice:
        s["goal"] = "rate"
        ok = free == "free"
        t.say(f"{label} {span(a, b)} ke liye {'available hai ✅' if ok else 'ki availability team confirm karegi'}\nIn dates ka exact rate main team se confirm karwa deta hoon.",
              f"{label} {'is available' if ok else 'needs a check by our team'} for {span(a, b)}{' ✅' if ok else '.'}\nI will get the exact price for these dates from our team.")
        return human(x)
    s["quote_id"], s["awaiting"] = str(q["id"]), "book"
    t.steps.append({"tool": "pricing.quote", "result": {"list": q["list_total"], "current": q["current_total"]}})
    n = (b - a).days
    if free == "free":
        t.say(f"{label} {span(a, b)} ke liye available hai ✅", f"{label} is available for {span(a, b)} ✅")
    else:
        t.say(f"{label}, {span(a, b)}: itne rooms ki availability team confirm karegi.", f"{label}, {span(a, b)}: our team will confirm that many rooms.")
    t.say(f"Total: {rs(q['current_total'])} ({n} raat, {s['guests']} guests).\nBooking request bhej doon?", f"Total: {rs(q['current_total'])} ({n} night{'s' * (n > 1)}, {s['guests']} guests).\nShall I send the booking request?")
    book_buttons(t)
    return x


def book_buttons(t: Turn) -> None:
    t.button("Haan, book karein", "Yes, book it", "book")
    t.button("Dusre options", "Other options", "more")
    t.button("Team se baat", "Talk to the team", "human")


def taken(t: Turn, p, a: date, b: date, rooms: int) -> None:
    s = t.s
    s.pop("quote_id", None)
    t.say(f"{p.name} {span(a, b)} ke liye booked hai.", f"{p.name} is already booked for {span(a, b)}.")
    dates = availability.other_dates(p, a, b, s.get("room", ""), rooms)
    found = [m for m in matches(t) if m[1].id != p.id]
    others = ([m for m in found if m[1].kind == p.kind] or found)[:3]  # a farmhouse for a farmhouse, if there is one
    if others:
        t.say("Inhi dates par ye options available hain:", "These are available on the same dates:")
        t.cards = [card(t, q, w, st) for _, q, w, st in others]
        s["shown"] = [q.id for _, q, _, _ in others]
    if dates:
        t.say(f"{p.name} in dates par khali hai:", f"{p.name} is free on these dates:")
        for c, d in dates:
            t.quick.append({"label": f"{c.day} {c:%b} – {d.day} {d:%b}", "payload": f"dates:{c}:{d}"})
    if not dates and not others:
        t.say("Koi aur date chalegi?", "Would another date work?")
        t.ask, s["awaiting"] = "dates", "dates"


# ---------------------------------------------------------------- knowledge

def knowledge_node(x: G) -> G:
    t, s = x["t"], x["t"].s
    if t.h.property_id:
        s["topic"] = t.h.property_id  # "Hero Farm me pool hai?" - "aur wahan kitchen?": still Hero Farm, chosen or not
    pid = next((i for i in (s.get("topic"), s.get("property_id")) if i in t.props), None)
    asked = knowledge.concepts(t.text)
    if pid:
        targets = [t.props[pid]]
    elif s.get("shown") and any(i in t.props for i in s["shown"]):
        targets = [t.props[i] for i in s["shown"] if i in t.props][:3]
    else:
        targets = [m[1] for m in matches(t)] or list(t.props.values())
        # those that say the very word come first: "breakfast" -> the hotel, not a kitchen for "own meals"
        said = [p for p in targets if any(w in h["text"].lower() for w in knowledge.own_words(t.text) for h in knowledge.search(t.text, p.id, 2))]
        targets = said or targets
    if "photos" in asked:
        show = [p for p in targets if t.seen(p.id, "images")][:3]
        if len(show) == 1 and show[0].raw.get("images"):
            p = show[0]
            t.images = [u for i in p.raw["images"] if not re.search(r"\.(mp4|webm|mov)$", i, re.I) and (u := site.media(i))][:6]
            t.say(f"Ye rahi {p.name} ki photos. Saari photos: {site.page_url(p)}", f"Here are photos of {p.name}. All photos: {site.page_url(p)}")
        else:
            t.cards = [card(t, p) for p in show]
            t.say("Ye rahi photos, poori gallery \"Poori details\" mein hai.", "Here you go. The full gallery is under \"Poori details\".")
        return nudge(x)
    if t.payload.startswith("about:"):
        p = targets[0]
        t.cards = [card(t, p)]
        top = [d for d in knowledge._load() if d["property_id"] == p.id and d["visibility"] == "public" and d["category"] in ("amenity", "fact", "rule")][:8]
        t.parts.append(f"{p.name}:\n" + "\n".join(f"• {d['text']}" for d in top))
        return nudge(x)
    lines, secret = [], []
    for p in targets:
        if len(lines) == 4:
            break
        hits = knowledge.search(t.text, p.id, 4 if len(targets) == 1 else 2)
        if approved := [h for h in hits if h["visibility"] == "restricted" and h["source"].removeprefix("site:") in t.approved]:
            for h in approved:
                h["visibility"] = "public"
        ok = [h for h in hits if h["visibility"] == "public"]
        secret += [h for h in hits if h["visibility"] == "restricted"]
        t.chunks += ok
        ok = ok[:3] if len(targets) == 1 else ok[:1]
        if ok:
            t.facts += [f"{p.name}: {h['text']}" for h in ok]
            lines.append(f"{p.name}:\n" + "\n".join(f"• {h['text']}" for h in ok) if len(targets) == 1 else f"• {p.name}: {ok[0]['text']}")
    covered = {c for h in t.chunks for c in h["covers"]}
    missing = sorted((asked - {"size", "capacity", "photos"}) - covered) if t.chunks else []
    if lines:
        t.parts.append("\n".join(lines))
        if missing:
            m = ", ".join(w.upper() if len(w) < 3 else w for w in missing)
            t.say(f"{m} ke baare mein confirmed info mere paas nahi hai, team se confirm karwa sakta hoon.", f"I have no confirmed information about: {m}. Our team can confirm it.")
    elif secret:
        t.fixed = True
        t.attention = "Wants a restricted detail: " + ", ".join(sorted({h["source"].removeprefix("site:") or h["category"] for h in secret}))
        t.say("Ye detail team ke approval ke baad share hoti hai. Maine unhe bata diya hai.", "This detail is shared after our team approves it. I have let them know.")
    else:
        t.unsure = True
        t.say("Iski confirmed jaankari mere paas nahi hai, main galat nahi bataunga. Team se confirm karwa doon?", "I do not have confirmed information on that and do not want to guess. Shall I check with our team?")
        t.button("Team se poochein", "Ask the team", "human")
        return x
    return nudge(x)


def nudge(x: G) -> G:
    """After an answer: the next step, without asking anything twice"""
    x["t"].hint = True
    t, s = x["t"], x["t"].s
    if s.get("quote_id") and (q := booking.get_quote(s["quote_id"], t.conv)) and q["status"] == "open" and not q["expired"]:
        s["awaiting"] = "book"
        t.button("Book karein", "Book it", "book")
    elif t.prop and not s.get("check_in"):
        ask_dates(t)
    elif t.prop and s.get("check_in") and s.get("check_out") and not s.get("guests"):
        ask_guests(t)
    elif not t.prop and s.get("shown"):
        for i in [i for i in s["shown"] if i in t.props][:3]:
            t.quick.append({"label": t.props[i].name, "payload": f"prop:{i}"})
    elif not t.prop and not s.get("guests"):
        ask_guests(t)
    return x


# ---------------------------------------------------------------- negotiation, booking, people

def negotiation_node(x: G) -> G:
    t, s = x["t"], x["t"].s
    q = booking.get_quote(s.get("quote_id"), t.conv)
    if not q or q["expired"] or not t.prop:
        s.pop("quote_id", None)
        return stay(x)
    if q["status"] == "requested":
        t.say(f"Aapki request {rs(q['current_total'])} par team ko ja chuki hai. Rate ke baare mein ab team aapse baat karegi.", f"Your request for {rs(q['current_total'])} is with our team. They will discuss the price with you.")
        return x
    cfg = t.cfg(q["property_id"])
    d = negotiation.decide(q["list_total"], q["current_total"], q["floor_total"], q["rounds"], t.h.offer, cfg.negotiation)
    if t.h.offer:
        s["last_offer"] = t.h.offer
    db.run("UPDATE quotes SET current_total = %s, rounds = %s, expires_at = now() + make_interval(mins => %s) WHERE id = %s", (d.total, d.rounds, settings.quote_minutes, q["id"]))
    t.steps.append({"tool": "negotiation.decide", "args": {"offer": t.h.offer}, "result": {"kind": d.kind, "total": d.total, "round": d.rounds}})
    s["awaiting"], amount = "book", rs(d.total)
    n = (q["check_out"] - q["check_in"]).days
    good = card(t, t.prop)["amenities"][:3]
    t.facts += [f"{t.prop.name}: {', '.join(good)}", f"{n} nights, {q['guests']} guests"]
    if d.kind == "accept":
        t.say(f"Done! {amount} total ({n} raat) mein final karte hain. Booking request bhej doon?", f"Done! {amount} in total ({n} night{'s' * (n > 1)}). Shall I send the booking request?")
    elif d.kind == "counter":
        t.say(f"Aapki baat samajh sakta hoon. {t.prop.name} poori property hai{' jisme ' + ', '.join(good) + ' hai' if good else ''}. Aapke liye {amount} total kar sakta hoon. Book kar doon?" if t.prop.kind != "hotel" else f"Aapke liye {amount} total kar sakta hoon. Book kar doon?",
              f"I understand. For you I can do {amount} in total. Shall I book it?")
    elif d.kind == "final":
        t.say(f"{amount} total mera best rate hai in dates ke liye. Is par booking request bhej doon?", f"{amount} in total is the best I can offer for these dates. Shall I send the booking request?")
    else:
        t.say(f"In dates ka rate {amount} fixed hai. Booking request bhej doon?", f"The price for these dates is fixed at {amount}. Shall I send the booking request?")
    t.button("Haan, book karein", "Yes, book it", "book")
    if d.kind in ("final", "fixed"):
        t.button("Manager se poochein", "Ask the manager", "special")
    return x


def contact(t: Turn) -> bool:
    """Name and phone are needed before anything goes to the team. True = both are there"""
    s = t.s
    t.fixed = t.h.intent == "details" or bool(t.h.phone)
    t.next = "their name and mobile number, so that the team can call"
    if not s.get("name"):
        s["awaiting"] = "name"
        t.say("Aapka naam bata dijiye." if s.get("phone") else "Aapka naam aur mobile number bata dijiye.", "May I have your name, please?" if s.get("phone") else "May I have your name and mobile number, please?")
        return False
    if not s.get("phone"):
        s["awaiting"] = "phone"
        t.say(f"Thank you {s['name']}! Aapka 10 digit mobile number?", f"Thank you {s['name']}! Your 10-digit mobile number?")
        return False
    return True


def booking_node(x: G) -> G:
    t, s = x["t"], x["t"].s
    q = booking.get_quote(s.get("quote_id"), t.conv)
    if not q or q["expired"] or not t.prop:
        s.pop("quote_id", None)
        return stay(x)
    if not contact(t):
        return x
    try:
        r = booking.request(t.conv, q, s["name"], s["phone"], t.channel)
        t.steps.append({"tool": "booking.request", "result": r})
    except site.SiteDown:
        t.say("Abhi booking system se connect nahi ho paa raha. Thodi der mein phir try karein, ya team se baat kar lein.", "I cannot reach the booking system right now. Please try again shortly, or talk to our team.")
        t.button("Phir try karein", "Try again", "book")
        t.button("Team se baat", "Talk to the team", "human")
        return x
    except booking.Changed as e:
        t.steps.append({"tool": "booking.request", "result": f"changed: {e}"})
        s.pop("quote_id", None)
        if str(e) == "price":
            t.say("Is beech rate update hua hai, naya rate ye hai:", "The price has been updated in the meantime. The new price:")
        elif str(e) == "gone":
            s.pop("property_id", None)
            t.say("Ye property ab available nahi hai. Dusre options dekhte hain.", "This property is no longer available. Let us look at other options.")
        site.forget()
        t.props = site.properties()
        return stay(x)
    s["goal"], s["awaiting"], t.fixed = None, None, True
    if r["new"]:
        t.attention = "Booking request"
        t.say(f"Aapki booking request bhej di hai 🎉\n{t.prop.name}, {span(q['check_in'], q['check_out'])}, {q['guests']} guests, total {rs(q['current_total'])}.\nTeam {s['phone']} par contact karegi. Booking token payment ke baad confirm hogi.",
              f"Your booking request is sent 🎉\n{t.prop.name}, {span(q['check_in'], q['check_out'])}, {q['guests']} guests, total {rs(q['current_total'])}.\nOur team will contact you on {s['phone']}. The booking is confirmed after the token payment.")
    else:
        t.say(f"Aapki request pehle se team ke paas hai. Woh {s['phone']} par contact karenge.", f"Our team already has your request and will contact you on {s['phone']}.")
    return x


def human(x: G) -> G:
    t, s = x["t"], x["t"].s
    goal = s.get("goal") or "human"
    if not contact(t):
        return x
    key = "|".join(str(s.get(k)) for k in ("property_id", "check_in", "check_out", "guests", "room"))
    sent = s.setdefault("sent", {})
    s["awaiting"], s["goal"], t.fixed = None, None, True
    if sent.get(goal) == key:
        t.say(f"Team ko bata diya hai, woh {s['phone']} par contact karegi.", f"Our team has your request and will contact you on {s['phone']}.")
        return x
    what = {"human": "wants to talk to the team", "rate": "needs the PRICE for these dates (none is entered in the AI admin)", "special": "asks for a special price"}[goal]
    note = f"From the chat ({t.channel}): customer {what}."
    if s.get("room"):
        note += f" Room: {s['room']}."
    if goal == "special":
        q = booking.get_quote(s.get("quote_id"), t.conv)
        note += f" Our last price: {rs(q['current_total'])}." if q else ""
        note += f" Their offer: {rs(s['last_offer'])}." if s.get("last_offer") else ""
    elif t.text and t.h.intent != "details":
        note += f" Last message: {t.text[:300]}"
    booking.ask_team(t.conv, goal, t.prop, s, note)
    sent[goal] = key
    t.attention = {"human": "Wants to talk to a person", "rate": "Needs a price", "special": "Asks for a special price"}[goal]
    t.say(f"Ho gaya! Team {s['phone']} par jaldi contact karegi.", f"Done! Our team will contact you on {s['phone']} soon.")
    return x


def smalltalk(x: G) -> G:
    t, s, i = x["t"], x["t"].s, x["t"].h.intent
    if i == "thanks":
        t.say("Aapka swagat hai! Kuch aur poochna ho to yahin message kar dijiye.", "You are welcome! Message here any time.")
        return x
    if t.h.no and s.get("awaiting") == "book":
        t.next = "whether they want other options or have a question"
        t.say("Koi baat nahi. Dusre options dekhein, ya koi sawaal hai?", "No problem. Would you like other options, or do you have a question?")
        t.button("Dusre options", "Other options", "more")
        t.button("Team se baat", "Talk to the team", "human")
        return x
    if i in ("greeting", "restart"):
        t.parts.append(welcome(t))
    elif i == "other" and nlu.asks_who(t.text):
        t.say("Main Basera Stay's ka AI assistant hoon, insaan nahi. Property, dates aur rate turant bata sakta hoon, aur chahein to team se baat bhi karwa sakta hoon.",
              "I am Basera Stay's AI assistant, not a person. I can tell you about properties, dates and prices right away, or connect you with our team.")
        return nudge(x)
    elif i == "other":
        t.say("Main property dikhane, availability check karne aur booking mein help kar sakta hoon.", "I can show properties, check availability and help you book.")
    if t.prop:
        return stay(x)
    return discovery(x)


# ---------------------------------------------------------------- respond

def respond(x: G) -> G:
    t, s = x["t"], x["t"].s
    draft = "\n".join(p for p in t.parts if p)
    t.reply = draft
    if t.fixed or t.h.intent in ("restart", "thanks") or t.h.intent == "greeting" and not t.prop or not llm.on():
        return x
    out = talk.compose(t, draft)
    if not out:
        return x
    t.reply, web = out["reply"], t.channel == "web"
    if not web:
        t.reply = t.reply.replace("**", "*")
    if t.hint and not out.get("asks_next"):  # it went on talking instead of asking: no picker under it
        t.ask, t.quick = "", [q for q in t.quick if q["payload"] in ("book", "human")]
        s["awaiting"] = s.get("awaiting") if s.get("awaiting") == "book" else None
    if t.cards and (kept := [c for i in out["show"] for c in t.cards if c["id"] == i]):
        t.cards = kept  # the ones it speaks about, in its order
        if s.get("shown"):
            s["shown"] = [c["id"] for c in kept]
    if not t.cards and (show := [i for i in out["show"] if i not in s.get("shown", [])]) and not t.prop:
        fits = {m[1].id: m for m in matches(t)}  # never a card for a place that is too small or booked
        t.cards = [card(t, fits[i][1], fits[i][2], fits[i][3]) for i in show if i in fits][:3]
        if t.cards:
            s["shown"] = [c["id"] for c in t.cards]
    named = [i for i, p in t.props.items() if re.search(rf"\b{re.escape(p.name.lower())}\b", t.reply.lower())]
    named = [i for i in named if not any(i != j and t.props[i].name in t.props[j].name for j in named)]
    if len(named) == 1 and not t.prop:
        s["topic"] = named[0]  # "book it", "can we bring our dog": the one just talked about
    if t.unsure and out.get("answered"):
        t.quick = [q for q in t.quick if q["payload"] != "human"]
    if out.get("answered") is False:
        t.steps.append({"tool": "answer", "result": "unknown"})
        if not any(q["payload"] == "human" for q in t.quick):
            t.button("Team se poochein", "Ask the team", "human")
    if web and not t.ask:  # a calendar is question enough
        t.quick += [{"label": x, "payload": ""} for x in out["suggestions"]][:max(0, 4 - len(t.quick))]
    return x


def _timed(name, fn):
    def run(x: G) -> G:
        at = time.perf_counter()
        if x["t"].on_step:
            x["t"].on_step(name)
        fn(x)
        x["t"].steps.append({"node": name, "ms": round((time.perf_counter() - at) * 1000, 1)})
        return x
    return run


NODES = {"discovery": discovery, "stay": stay, "knowledge": knowledge_node, "negotiation": negotiation_node, "booking": booking_node, "human": human, "smalltalk": smalltalk}


def _build():
    g = StateGraph(G)
    g.add_node("understand", _timed("understand", understand))
    g.add_node("respond", _timed("respond", respond))
    for name, fn in NODES.items():
        g.add_node(name, _timed(name, fn))
        g.add_edge(name, "respond")
    g.add_edge(START, "understand")
    g.add_conditional_edges("understand", route, list(NODES))
    g.add_edge("respond", END)
    return g.compile()


graph = _build()


def run(t: Turn) -> Turn:
    graph.invoke({"t": t})
    return t
