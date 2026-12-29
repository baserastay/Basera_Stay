"""Quotes, booking requests and the hand-over to the team.

The agent never writes a booking into the website: there an admin confirms it after the token payment. A request goes to
the website's own Enquiries inbox (which also sends the owner's WhatsApp alert), with property, dates and agreed price.
"""
import logging
from datetime import date

import httpx
from psycopg.types.json import Jsonb

from . import availability, db, policy, pricing, site
from .config import settings

log = logging.getLogger("agent.booking")


class Changed(Exception):
    """Something is different from what the customer was told: 'taken', 'price' or 'gone'"""


def quote(conv: str, p, cfg, g, a: date, b: date, guests: int, room: str, rooms: int) -> dict:
    """The open quote for exactly this stay, or a new one. Asking again never starts the bargaining over."""
    price = pricing.calculate(p, cfg, g, a, b, guests, room, rooms)
    floor = pricing.floor_of(price.total, (b - a).days, rooms, price.negotiable, cfg)
    with db.tx() as c:
        old = c.execute("""SELECT * FROM quotes WHERE conversation_id = %s AND property_id = %s AND room = %s AND rooms = %s AND check_in = %s
                           AND check_out = %s AND guests = %s ORDER BY created_at DESC LIMIT 1""", (conv, p.id, room, rooms, a, b, guests)).fetchone()
        same = old and old["list_total"] == price.total and (old["approved_by"] or old["floor_total"] == floor)
        c.execute("UPDATE quotes SET status = 'replaced' WHERE conversation_id = %s AND status = 'open' AND id IS DISTINCT FROM %s", (conv, old["id"] if same else None))
        if same:  # also when the customer looked at another stay in between: the agreed price is kept
            return c.execute("""UPDATE quotes SET status = CASE WHEN status = 'replaced' THEN 'open' ELSE status END,
                                expires_at = now() + make_interval(mins => %s) WHERE id = %s RETURNING *""", (settings.quote_minutes, old["id"])).fetchone()
        return c.execute("""INSERT INTO quotes (conversation_id, property_id, room, rooms, check_in, check_out, guests, list_total, current_total,
                            floor_total, negotiable, breakdown, expires_at)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now() + make_interval(mins => %s)) RETURNING *""",
                         (conv, p.id, room, rooms, a, b, guests, price.total, price.total, floor, price.negotiable, Jsonb(price.lines), settings.quote_minutes)).fetchone()


def get_quote(qid: str | None, conv: str) -> dict | None:
    """Only a quote of this very conversation"""
    return db.one("SELECT *, expires_at < now() AS expired FROM quotes WHERE id = %s AND conversation_id = %s AND status <> 'replaced'", (qid, conv)) if qid else None


def request(conv: str, q: dict, name: str, phone: str, channel: str) -> dict:
    """Checks everything again with fresh data, then files the request. Two customers at the same moment: one waits for the other."""
    props = site.fetch(max_age=0)
    p = props.get(q["property_id"])
    if not p:
        raise Changed("gone")
    cfg, g = policy.property_config(p.id), policy.global_config()
    with db.tx() as c:
        c.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"hold:{p.id}",))
        done = c.execute("SELECT 1 FROM holds WHERE quote_id = %s AND expires_at > now()", (q["id"],)).fetchone()
        if done:
            return {"new": False}
        status = availability.check(p, q["check_in"], q["check_out"], room=q["room"], rooms=q["rooms"], conversation=conv, con=c)
        if status == "taken":
            raise Changed("taken")
        try:
            now = pricing.calculate(p, cfg, g, q["check_in"], q["check_out"], q["guests"], q["room"], q["rooms"])
        except (pricing.NoPrice, pricing.MinNights):
            raise Changed("price") from None
        floor = pricing.floor_of(now.total, (q["check_out"] - q["check_in"]).days, q["rooms"], now.negotiable, cfg)
        if now.total != q["list_total"] or (not q["approved_by"] and q["current_total"] < floor):
            raise Changed("price")
        # one open request per customer and property: a new one takes the place of the old one
        c.execute("DELETE FROM holds WHERE conversation_id = %s AND property_id = %s", (conv, p.id))
        c.execute("DELETE FROM holds WHERE quote_id = %s", (q["id"],))
        c.execute("""INSERT INTO holds (quote_id, conversation_id, property_id, room, rooms, check_in, check_out, expires_at)
                     VALUES (%s, %s, %s, %s, %s, %s, %s, now() + make_interval(mins => %s))""",
                  (q["id"], conv, p.id, q["room"], q["rooms"], q["check_in"], q["check_out"], settings.hold_minutes))
        c.execute("UPDATE quotes SET status = 'requested' WHERE id = %s", (q["id"],))
        room = f", {q['rooms']} x {q['room']}" if q["room"] else ""
        note = f"BOOKING REQUEST from the chat ({channel}). Agreed total: Rs {q['current_total']:,} (first quote Rs {q['list_total']:,}){room}."
        if q["approved_by"]:
            note += f" Special price approved by {q['approved_by']}."
        if status == "ask":
            note += " CHECK: are enough rooms free?"
        _handoff(c, conv, "booking", p, name, phone, q["check_in"], q["check_out"], q["guests"], note)
    return {"new": True, "ask": status == "ask"}


def _handoff(c, conv, kind, p, name, phone, a, b, guests, note) -> None:
    body = {"name": name, "phone": phone, "message": note[:3000], "source": "other"}
    if p:
        body |= {"propertyId": p.id, "propertyTitle": p.raw.get("title", "")[:200]}
    if a and b:
        body |= {"checkIn": str(a), "checkOut": str(b)}
    if guests:
        # the website refuses more guests than the property takes: then the number is only in the message
        if p and p.kind != "hotel" and p.capacity and guests > p.capacity:
            body["message"] += f" Guests: {guests} (more than the property's limit)."
        elif p and p.kind == "hotel":
            body["message"] += f" Guests: {guests}."
        else:
            body["guests"] = str(guests)
    c.execute("INSERT INTO handoffs (conversation_id, kind, body) VALUES (%s, %s, %s)", (conv, kind, Jsonb(body)))


def ask_team(conv: str, kind: str, p, state: dict, note: str) -> None:
    a, b = (date.fromisoformat(state[k]) if state.get(k) else None for k in ("check_in", "check_out"))
    with db.tx() as c:
        _handoff(c, conv, kind, p, state["name"], state["phone"], a, b, state.get("guests"), note)


def send_handoffs() -> int:
    """Background: brings waiting requests to the website. Not reachable = tried again later, never lost."""
    sent = 0
    for h in db.rows("SELECT * FROM handoffs WHERE status = 'pending' AND next_at <= now() ORDER BY id LIMIT 20"):
        try:
            r = httpx.post(f"{settings.site_api_url}/api/v1/enquiries", json=h["body"], timeout=10)
            ok, retry, err = r.status_code == 201, r.status_code == 429 or r.status_code >= 500, f"{r.status_code}: {r.text[:300]}"
        except httpx.HTTPError as e:
            ok, retry, err = False, True, f"{type(e).__name__}: {e}"[:300]
        if ok:
            db.run("UPDATE handoffs SET status = 'sent', attempts = attempts + 1, error = '' WHERE id = %s", (h["id"],))
            sent += 1
        else:
            log.warning("Handoff %s not delivered: %s", h["id"], err)
            db.run("""UPDATE handoffs SET status = %s, attempts = attempts + 1, error = %s, next_at = now() + make_interval(mins => %s) WHERE id = %s""",
                   ("pending" if retry else "failed", err, min(60, 2 ** min(h["attempts"], 6)), h["id"]))
    return sent
