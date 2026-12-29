"""Is it free? Answered only from the website's own booked dates plus requests other chat customers just made."""
from datetime import date, timedelta

from . import db, site
from .nlu import today

MAX_NIGHTS = 30
MAX_AHEAD = 731  # same as the website's enquiry form


def nights(a: date, b: date) -> list[date]:
    return [a + timedelta(i) for i in range((b - a).days)]


def problem(a: date, b: date) -> str | None:
    """past / far / long / order, or None"""
    if a < today():
        return "past"
    if b <= a:
        return "order"
    if (b - a).days > MAX_NIGHTS:
        return "long"
    return "far" if (a - today()).days > MAX_AHEAD else None


def rooms_needed(p: site.Property, guests: int, room: str) -> int:
    r = next((r for r in p.rooms if r["name"] == room), None)
    each = (r or {}).get("guests") or p.capacity or 2
    return max(1, -(-guests // each))


def check(p: site.Property, a: date, b: date, *, room: str = "", rooms: int = 1, conversation: str | None = None, con=None) -> str:
    """'free', 'taken', or 'ask' (a hotel with several rooms: the website only says when a category is FULL)"""
    want = {d.isoformat() for d in nights(a, b)}
    held = (con.execute if con else db.rows)
    sql = """SELECT room, rooms, check_in, check_out FROM holds WHERE property_id = %s AND expires_at > now()
             AND check_in < %s AND check_out > %s AND (%s::uuid IS NULL OR conversation_id <> %s::uuid)"""
    args = (p.id, b, a, conversation, conversation)
    others = held(sql, args).fetchall() if con else held(sql, args)
    if p.kind != "hotel":
        return "taken" if others or want & set(p.raw.get("bookedDates") or []) else "free"
    if want & set(p.raw.get("bookedDates") or []):
        return "taken"
    cats = [r for r in p.rooms if not room or r["name"] == room]
    if not cats:
        return "ask"
    left = [r for r in cats if not want & set(r.get("bookedDates") or [])]
    if not left:
        return "taken"
    if room and left[0].get("count"):
        busy = max((sum(h["rooms"] for h in others if h["room"] == room and h["check_in"] <= d < h["check_out"]) for d in nights(a, b)), default=0)
        if busy + rooms > left[0]["count"]:
            return "taken"
        if busy or rooms > 1:
            return "ask"
    return "free"


def other_dates(p: site.Property, a: date, b: date, room: str = "", rooms: int = 1, limit: int = 3) -> list[tuple[date, date]]:
    """Free stays of the same length close to the wished one, nearest first"""
    n, out = b - a, []
    for off in sorted(range(-10, 22), key=lambda x: (abs(x), x)):
        s = a + timedelta(off)
        if off and not problem(s, s + n) and check(p, s, s + n, room=room, rooms=rooms) == "free":
            out.append((s, s + n))
            if len(out) == limit:
                break
    return sorted(out)
