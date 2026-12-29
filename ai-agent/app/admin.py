"""Admin of the agent (/admin). Login = the website's own admin accounts: the password is checked by the website's API and not kept here.
An admin may change things, a viewer may only look."""
import time

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from . import availability, booking, chat, db, knowledge, llm, policy, pricing, site, whatsapp
from .config import settings
from datetime import date

router = APIRouter(prefix="/admin/api")
COOKIE = "basera_ai_admin"
_seen: dict[str, tuple[float, dict]] = {}


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    login: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)


@router.post("/login")
def login(b: Login, req: Request, res: Response):
    try:
        # the visitor's address goes along, so the website's own limit on wrong passwords counts per person
        r = httpx.post(f"{settings.site_api_url}/api/v1/auth/login", json=b.model_dump(), timeout=10, headers={"X-Forwarded-For": req.client.host if req.client else ""})
        d = r.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "The website's API cannot be reached") from None
    if r.status_code != 200:
        raise HTTPException(r.status_code if r.status_code in (400, 401, 403, 429) else 502, d.get("error") or "Login failed")
    if d["data"]["user"].get("role") not in ("admin", "viewer"):
        raise HTTPException(403, "This account is not an admin")
    res.set_cookie(COOKIE, d["data"]["token"], httponly=True, secure=settings.cookie_secure, samesite="strict", max_age=12 * 3600)
    return {"name": d["data"]["user"].get("name"), "role": d["data"]["user"]["role"]}


@router.post("/logout")
def logout(req: Request, res: Response):
    _seen.pop(req.cookies.get(COOKIE, ""), None)
    res.delete_cookie(COOKIE)
    return {"ok": True}


def user(req: Request) -> dict:
    token = req.cookies.get(COOKIE, "")
    if not token:
        raise HTTPException(401, "Please log in")
    hit = _seen.get(token)
    if not hit or time.monotonic() - hit[0] > 60:  # a blocked admin is out after a minute at the latest
        try:
            r = httpx.get(f"{settings.site_api_url}/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}, timeout=8)
            me = r.json().get("data") if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            raise HTTPException(502, "The website's API cannot be reached") from None
        if not me or me.get("role") not in ("admin", "viewer"):
            _seen.pop(token, None)
            raise HTTPException(401, "Please log in again")
        if len(_seen) > 200:
            _seen.clear()
        hit = _seen[token] = (time.monotonic(), me)
    return hit[1]


def editor(me: dict = Depends(user)) -> dict:
    if me["role"] != "admin":
        raise HTTPException(403, "You are logged in as a Viewer: you can look, but not change anything")
    return me


@router.get("/me")
def me(u: dict = Depends(user)):
    return {"name": u.get("name"), "role": u["role"]}


def _guard(fn, *a):
    try:
        return fn(*a)
    except site.SiteDown:
        raise HTTPException(502, "The website's API cannot be reached") from None


@router.get("/overview")
def overview(_: dict = Depends(user)):
    props = _guard(site.properties)
    stats = db.one("""SELECT count(*) AS turns, count(DISTINCT conversation_id) AS conversations, coalesce(sum(cost_usd), 0) AS cost, count(*) FILTER (WHERE error <> '') AS errors,
                      percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) AS p95 FROM traces WHERE created_at > now() - interval '30 days'""")
    stats["requests"] = db.one("SELECT count(*) AS n FROM handoffs WHERE kind = 'booking' AND created_at > now() - interval '30 days'")["n"]
    out = []
    synced = {r["id"]: r for r in db.rows("SELECT p.id, p.version, p.synced_at, count(c.id) AS chunks FROM properties p LEFT JOIN chunks c ON c.property_id = p.id GROUP BY p.id")}
    for p in props.values():
        cfg, r = policy.property_config(p.id), synced.get(p.id) or {}
        priced = bool(cfg.pricing.weekday) if p.kind != "hotel" else any(x.weekday for x in cfg.pricing.rooms.values()) or any(x.get("price") for x in p.rooms)
        out.append({"id": p.id, "name": p.name, "code": p.raw.get("code"), "kind": p.kind, "location": p.raw.get("location"), "capacity": p.capacity, "site_guests": p.raw.get("guests"), "site_price": p.raw.get("price"),
                    "rooms": [{"name": x["name"], "price": x.get("price"), "count": x.get("count")} for x in p.rooms], "priced": priced, "facts": len(cfg.facts), "negotiation": cfg.negotiation.enabled, "chunks": r.get("chunks", 0), "version": r.get("version", 0), "synced_at": r.get("synced_at")})
    return {"properties": out, "stats": stats, "model": f"{llm.provider().name}, {llm.model()}" if llm.provider() else "", "model_error": llm.problem(), "whatsapp": settings.wa_on, "site_error": site.last_error,
            "failed_handoffs": db.rows("SELECT id, kind, body, error, attempts, status FROM handoffs WHERE status = 'failed' OR (status = 'pending' AND attempts > 0) ORDER BY id DESC LIMIT 20"), "fields": policy.FIELDS}


@router.get("/knowledge/{pid}")
def known(pid: str, _: dict = Depends(user)):
    """What the bot has from the website, with the lines the admin switched off"""
    p = _guard(site.properties).get(pid)
    if not p:
        raise HTTPException(404, "Property not found")
    cfg = policy.property_config(pid)
    docs = knowledge.documents(p, cfg.model_copy(update={"skip": [], "facts": []}), policy.global_config())
    return [{"text": d["text"], "category": d["category"], "used": d["text"] not in cfg.skip} for d in docs]


class Ask(Body):
    property_id: str
    question: str = Field(min_length=1, max_length=300)


@router.post("/ask")
def ask(b: Ask, _: dict = Depends(user)):
    """The facts the bot would answer from. Nothing is stored and no customer is involved."""
    return [{"text": h["text"], "own": h["source"] == "site:", "visibility": h["visibility"]} for h in knowledge.search(b.question, b.property_id, 3)]


@router.get("/unanswered")
def unanswered(_: dict = Depends(user)):
    """Questions of the last 30 days without an answer. One disappears by itself as soon as the bot finds something."""
    props = _guard(site.properties)
    out, seen = [], set()
    for r in db.rows("""SELECT t.user_text AS q, t.created_at AS at, c.state->>'property_id' AS pid FROM traces t JOIN conversations c ON c.id = t.conversation_id
                        WHERE t.created_at > now() - interval '30 days' AND (t.steps @> '[{"tool": "answer", "result": "unknown"}]' OR t.intent = 'question' AND t.chunks = '[]'
                        AND (t.reply LIKE 'Iski confirmed%%' OR t.reply LIKE 'I do not have confirmed%%')) ORDER BY t.id DESC LIMIT 200"""):
        k = (r["q"].strip().lower(), r["pid"])
        if k in seen or any(knowledge.search(r["q"], i, 1) for i in ([r["pid"]] if r["pid"] in props else props)):
            continue
        seen.add(k)
        out.append({"question": r["q"], "at": r["at"], "property_id": r["pid"] if r["pid"] in props else None})
        if len(out) == 10:
            break
    return out


@router.post("/sync")
def sync(u: dict = Depends(editor)):
    return _guard(site.sync, 0)


MODELS = {"global": policy.GlobalConfig, "property": policy.PropertyConfig}


def _model(key: str):
    kind, _, pid = key.partition(":")
    if kind not in MODELS or (kind == "property") != bool(pid):
        raise HTTPException(404, "Not found")
    if pid and not db.one("SELECT 1 FROM properties WHERE id = %s", (pid,)):
        raise HTTPException(404, "Property not found")
    return MODELS[kind]


@router.get("/config/{key}")
def get_config(key: str, _: dict = Depends(user)):
    value, version = policy.load(key) if _model(key) else ({}, 0)
    return {"value": _model(key)(**value).model_dump(mode="json"), "version": version,
            "history": db.rows("SELECT version, updated_by, updated_at FROM config_history WHERE key = %s ORDER BY version DESC LIMIT 20", (key,))}


@router.get("/config/{key}/{version}")
def old_config(key: str, version: int, _: dict = Depends(user)):
    r = db.one("SELECT value FROM config_history WHERE key = %s AND version = %s", (key, version))
    if not r:
        raise HTTPException(404, "Version not found")
    return r


class Save(Body):
    value: dict
    version: int


@router.put("/config/{key}")
def put_config(key: str, b: Save, u: dict = Depends(editor)):
    try:
        v = _model(key)(**b.value)
    except ValidationError as e:
        first = e.errors()[0]
        raise HTTPException(400, f"{' > '.join(str(x) for x in first['loc'])}: {first['msg']}".removeprefix(": ")) from None
    try:
        version = policy.save(key, v, b.version, u.get("name") or "admin")
    except policy.Conflict:
        raise HTTPException(409, "Somebody else saved in the meantime. Reload the page and try again.") from None
    db.audit(u.get("name") or "admin", "config", key=key, version=version)
    try:
        site.sync()  # visibility and facts count at once
    except site.SiteDown:
        pass  # the background sync does it
    return {"version": version}


class Try(Body):
    property_id: str
    check_in: date
    check_out: date
    guests: int = Field(ge=1, le=1000)
    room: str = ""


@router.post("/try-price")
def try_price(b: Try, _: dict = Depends(user)):
    p = _guard(site.fetch).get(b.property_id)
    if not p or not 0 < (b.check_out - b.check_in).days <= 60:
        raise HTTPException(400, "Choose a live property and dates in the right order")
    cfg, g = policy.property_config(p.id), policy.global_config()
    rooms = availability.rooms_needed(p, b.guests, b.room) if p.kind == "hotel" else 1
    try:
        x = pricing.calculate(p, cfg, g, b.check_in, b.check_out, b.guests, b.room, rooms)
    except pricing.NoPrice:
        raise HTTPException(400, "No price entered for this property") from None
    except pricing.MinNights as e:
        raise HTTPException(400, f"At least {e.nights} nights {e.name}".strip()) from None
    return {"total": x.total, "lines": x.lines, "lowest": pricing.floor_of(x.total, (b.check_out - b.check_in).days, rooms, x.negotiable, cfg),
            "availability": availability.check(p, b.check_in, b.check_out, room=b.room, rooms=rooms)}


@router.get("/conversations")
def conversations(attention: bool = False, _: dict = Depends(user)):
    return db.rows(f"""SELECT c.id, c.channel, CASE WHEN c.channel = 'whatsapp' THEN c.external_id ELSE '' END AS phone, c.status, c.state, c.needs_attention, c.updated_at,
        (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last FROM conversations c
        WHERE EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') {"AND (c.needs_attention <> '' OR c.status = 'human')" if attention else ''} ORDER BY c.updated_at DESC LIMIT 100""")


def _conv(cid: str) -> dict:
    try:
        r = db.one("SELECT * FROM conversations WHERE id = %s::uuid", (cid,))
    except Exception:
        r = None
    if not r:
        raise HTTPException(404, "Conversation not found")
    return r


@router.get("/conversations/{cid}")
def conversation(cid: str, _: dict = Depends(user)):
    c = _conv(cid)
    c["external_id"] = c["external_id"] if c["channel"] == "whatsapp" else ""
    return {"conversation": c, "messages": chat.history(cid, limit=200),
            "quotes": db.rows("SELECT * FROM quotes WHERE conversation_id = %s ORDER BY created_at DESC LIMIT 10", (cid,)),
            "handoffs": db.rows("SELECT id, kind, status, error, created_at FROM handoffs WHERE conversation_id = %s ORDER BY id DESC", (cid,)),
            "traces": db.rows("SELECT id, user_text, intent, steps, chunks, model, tokens_in, tokens_out, cost_usd, ms, error, created_at FROM traces WHERE conversation_id = %s ORDER BY id DESC LIMIT 30", (cid,))}


class Act(Body):
    action: str = Field(pattern="^(takeover|release|done|approve_field|delete)$")
    field: str = Field("", max_length=40)


@router.post("/conversations/{cid}/act")
def act(cid: str, b: Act, u: dict = Depends(editor)):
    _conv(cid)
    if b.action == "delete":
        db.run("DELETE FROM conversations WHERE id = %s", (cid,))
    elif b.action == "approve_field":
        if b.field and b.field not in policy.FIELDS:
            raise HTTPException(400, "Unknown field")
        # '' = the extra facts of a property that are marked "restricted"
        db.run("UPDATE conversations SET approved_fields = approved_fields || %s, needs_attention = '' WHERE id = %s AND NOT approved_fields @> %s", (Jsonb([b.field]), cid, Jsonb([b.field])))
    else:
        status = {"takeover": "human", "release": "bot"}.get(b.action)
        db.run("UPDATE conversations SET status = coalesce(%s, status), needs_attention = '' WHERE id = %s", (status, cid))
    db.audit(u.get("name") or "admin", b.action, conversation=cid, field=b.field)
    return {"ok": True}


def _deliver(c: dict, text: str, quick: list | None = None) -> str:
    """'' or what went wrong"""
    ext, err = None, ""
    if c["channel"] == "whatsapp":
        if not settings.wa_on:
            return "WhatsApp is not set up"
        ext, err = whatsapp.person_reply(c, text)
        if err:
            return err
    chat.add_message(c["id"], "agent", text, {"quick": quick} if quick else None, ext)
    return ""


class Reply(Body):
    text: str = Field(min_length=1, max_length=2000)


@router.post("/conversations/{cid}/reply")
def reply(cid: str, b: Reply, u: dict = Depends(editor)):
    c = _conv(cid)
    if err := _deliver(c, b.text.strip()):
        raise HTTPException(400, err)
    db.run("UPDATE conversations SET status = 'human', needs_attention = '', updated_at = now() WHERE id = %s", (cid,))
    db.audit(u.get("name") or "admin", "reply", conversation=cid)
    return {"ok": True}


class Approve(Body):
    total: int = Field(ge=1, le=100_000_000)


@router.post("/quotes/{qid}/approve")
def approve(qid: str, b: Approve, u: dict = Depends(editor)):
    """A special price, also below the agent's own limit. Only an admin can do this."""
    who = u.get("name") or "admin"
    q = db.one("SELECT * FROM quotes WHERE id::text = %s", (qid,))
    if not q or q["status"] != "open":
        raise HTTPException(400, "This quote is not open any more")
    if b.total > q["list_total"]:
        raise HTTPException(400, "The special price cannot be more than the first quote")
    c = _conv(str(q["conversation_id"]))
    old = q["current_total"]
    db.run("UPDATE quotes SET current_total = %s, approved_by = %s, expires_at = now() + interval '24 hours' WHERE id = %s", (b.total, who, qid))
    db.run("UPDATE conversations SET state = state || %s, needs_attention = '' WHERE id = %s", (Jsonb({"quote_id": str(q["id"]), "awaiting": "book"}), c["id"]))
    err = _deliver(c, f"Good news! Special price approve ho gaya: total ₹{b.total:,} ({q['check_in']:%d %b} – {q['check_out']:%d %b %Y}). Book karne ke liye 'book' likhein.", [{"label": "Book karein", "payload": "book"}])
    db.audit(who, "approve_price", quote=qid, old=old, new=b.total)
    return {"ok": True, "warning": err}


@router.post("/handoffs/{hid}/retry")
def retry(hid: int, u: dict = Depends(editor)):
    db.run("UPDATE handoffs SET status = 'pending', next_at = now() WHERE id = %s AND status <> 'sent'", (hid,))
    booking.send_handoffs()
    return db.one("SELECT status, error FROM handoffs WHERE id = %s", (hid,)) or {}
