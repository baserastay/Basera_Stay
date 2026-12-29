"""Read-only link to the website: GET /api/content, the same public data every visitor gets.

That answer already has no Wi-Fi password, caretaker, UPI or strict rules in it, leaves out hidden and deleted
properties, and counts the nights of confirmed bookings (own and from Airbnb etc.) in "bookedDates".
"""
import hashlib
import json
import re
import threading
import time
from dataclasses import dataclass

import httpx
from psycopg.types.json import Jsonb

from . import db, knowledge, policy
from .config import settings

FRESH = 15          # seconds a copy may be used before it is read again
STALE_LIMIT = 300   # older than this: property facts are not told any more


class SiteDown(Exception):
    pass


@dataclass
class Property:
    id: str
    raw: dict

    @property
    def name(self) -> str:
        return re.sub(r"\s*[–—-]\s*a unit of .*$", "", self.raw.get("title") or self.raw.get("cardTitle") or "", flags=re.I).strip()

    @property
    def kind(self) -> str:
        """farmhouse / airbnb / hotel, the way the website decides it (code FM / AB / HL)"""
        code, t = (self.raw.get("code") or "").upper()[:2], (self.raw.get("propertyType") or "").strip().lower()
        if code in ("FM", "AB", "HL"):
            return {"FM": "farmhouse", "AB": "airbnb", "HL": "hotel"}[code]
        if t == "tag:hotel" or self.raw.get("roomTypes"):
            return "hotel"
        return "airbnb" if t == "hotel" else "farmhouse"

    @property
    def capacity(self) -> int | None:
        """Most guests. The house rules sometimes say less than the "Guests" field: the smaller number counts."""
        nums = [int(n) for n in re.findall(r"\d+", self.raw.get("guests") or "") if int(n)]
        best = max(nums) if nums else None
        if self.kind != "hotel":
            for r in self.raw.get("houseRules") or []:
                m = re.search(r"maximum of ([\d\s-]+)\s*guests", r, re.I)
                if m and (n := [int(x) for x in re.findall(r"\d+", m[1])]):
                    best = min(best, max(n)) if best else max(n)
        return best

    @property
    def places(self) -> set[str]:
        """Its location, and the place in its title ("Hotel In Gurgaon")"""
        return place_words(self.raw.get("location")) | {m[1] for m in re.finditer(r"\bin\s+([a-z]{3,})", norm(self.name))}

    @property
    def rooms(self) -> list[dict]:
        return self.raw.get("roomTypes") or []


def norm(s: str | None) -> str:
    return re.sub(r"\bgurugram\b|\bgudgaon\b|\bgurgao\b", "gurgaon", (s or "").lower())


def place_words(s: str | None) -> set[str]:
    skip = {"near", "sector", "road", "the", "and", "sec", "phase", "village"}
    return {w for w in re.findall(r"[a-z]{3,}", norm(s)) if w not in skip}


_lock = threading.Lock()
_content: dict | None = None
_at = 0.0
last_error = ""


def fetch(max_age: float | None = None) -> dict[str, Property]:
    """Live properties, at most `max_age` (FRESH) seconds old. Raises SiteDown when the website cannot be read."""
    global _content, _at, last_error
    with _lock:
        if _content is None or time.monotonic() - _at > (FRESH if max_age is None else max_age):
            try:
                r = httpx.get(f"{settings.site_api_url}/api/content", timeout=5)
                r.raise_for_status()
                d = r.json()
                if not isinstance(d.get("properties"), list):
                    raise ValueError("unexpected answer")
                _content, _at, last_error = d, time.monotonic(), ""
            except (httpx.HTTPError, ValueError) as e:
                last_error = f"{type(e).__name__}: {e}"[:300]
                raise SiteDown(last_error) from e
        return _parse(_content)


def properties() -> dict[str, Property]:
    """For descriptions: the last copy is still good for a few minutes when the website does not answer."""
    try:
        return fetch()
    except SiteDown:
        if _content is not None and time.monotonic() - _at < STALE_LIMIT:
            return _parse(_content)
        raise


def _parse(content: dict) -> dict[str, Property]:
    return {str(p["id"]): Property(str(p["id"]), p) for p in content["properties"] if not p.get("hidden") and not p.get("deletedAt")}


def forget() -> None:
    global _content
    _content = None


def site_version() -> str:
    return str((_content or {}).get("version", ""))


def media(src: str) -> str:
    return src if src.startswith("http") else settings.site_url.rstrip("/") + src if src.startswith("/") else ""


def page_url(p: Property) -> str:
    """/property/<id> always works: the website sends it on to the property's own address"""
    return f"{settings.site_url.rstrip('/')}/property/{p.id}"


_sync_lock = threading.Lock()


def sync(max_age: float | None = None) -> dict:
    """Brings the knowledge base up to date. Only properties whose data or settings changed are worked on again."""
    with _sync_lock:
        props = fetch(max_age)
        g = policy.global_config()
        known = {r["id"]: r for r in db.rows("SELECT id, hash, live, version FROM properties")}
        out = {"changed": [], "removed": [], "total": len(props)}
        for pid, p in props.items():
            cfg = policy.property_config(pid)
            docs = knowledge.documents(p, cfg, g)
            data = {k: v for k, v in p.raw.items() if k != "bookedDates"}
            h = hashlib.sha256(json.dumps([data, docs], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
            old = known.get(pid)
            if old and old["hash"] == h and old["live"]:
                continue
            version = (old["version"] + 1) if old else 1
            with db.tx() as c:
                c.execute("""INSERT INTO properties (id, data, hash, version) VALUES (%s, %s, %s, %s)
                             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, hash = EXCLUDED.hash, version = EXCLUDED.version,
                             live = true, synced_at = now()""", (pid, Jsonb(data), h, version))
                knowledge.replace(c, p, docs, version)
            out["changed"].append(pid)
        for pid, r in known.items():
            if pid not in props and r["live"]:
                with db.tx() as c:
                    c.execute("UPDATE properties SET live = false, synced_at = now() WHERE id = %s", (pid,))
                    c.execute("DELETE FROM chunks WHERE property_id = %s", (pid,))
                out["removed"].append(pid)
        if out["changed"] or out["removed"]:
            knowledge.reset()
        knowledge.embed_missing()
        return out
