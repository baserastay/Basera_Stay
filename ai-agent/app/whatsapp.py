"""WhatsApp Business Cloud API: only carries messages. All answers come from chat.handle(), the same as on the website."""
import hashlib
import hmac
import logging
import re
import time
from datetime import datetime, timedelta, timezone

import httpx

from . import chat, db
from .config import settings

log = logging.getLogger("agent.whatsapp")
_client = httpx.Client(timeout=15)


def signed(body: bytes, header: str) -> bool:
    want = "sha256=" + hmac.new(settings.wa_app_secret.encode(), body, hashlib.sha256).hexdigest()
    return bool(settings.wa_app_secret) and hmac.compare_digest(want.encode(), (header or "").encode())


def receive(data: dict) -> None:
    """Stores what came in and answers at once; work_inbox() does the rest. The same message sent twice is stored once."""
    for entry in data.get("entry") or []:
        for change in entry.get("changes") or []:
            v = change.get("value") or {}
            if (v.get("metadata") or {}).get("phone_number_id") != settings.wa_phone_number_id:
                continue
            for m in v.get("messages") or []:
                text, button = _read(m)
                if m.get("id") and re.fullmatch(r"\d{6,20}", m.get("from") or ""):
                    db.run("INSERT INTO wa_inbox (id, phone, text, button) VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING", (m["id"], m["from"], text[:4000], button[:256]))
            for st in v.get("statuses") or []:
                err = "; ".join(str(e.get("title") or e.get("code")) for e in st.get("errors") or [])
                # updates can arrive in any order: "read" is not turned back into "delivered"
                db.run("""UPDATE messages SET delivery = %s WHERE external_id = %s AND role <> 'user' AND NOT (delivery = 'read' AND %s IN ('sent', 'delivered'))
                          AND NOT (delivery = 'delivered' AND %s = 'sent')""", ((st.get("status", "") + (f": {err}" if err else ""))[:200], st.get("id"), st.get("status"), st.get("status")))


def _read(m: dict) -> tuple[str, str]:
    kind = m.get("type")
    if kind == "text":
        return m["text"].get("body", ""), ""
    if kind == "interactive":
        r = m["interactive"].get("button_reply") or m["interactive"].get("list_reply") or {}
        return r.get("title", ""), r.get("id", "")
    if kind == "button":
        return m["button"].get("text", ""), ""
    return "", ""  # photo, voice, location...


def work_inbox() -> int:
    n = 0
    # oldest first, so one customer's messages stay in order
    for r in db.rows("SELECT * FROM wa_inbox WHERE NOT done AND attempts < 5 ORDER BY at, id LIMIT 20"):
        db.run("UPDATE wa_inbox SET attempts = attempts + 1 WHERE id = %s", (r["id"],))
        conv = chat.wa_session(r["phone"])
        # stopped half-way last time (restart): the answer may be saved already, so it is only sent again
        before = db.one("SELECT id FROM messages WHERE external_id = %s AND role = 'user'", (r["id"],))
        if before:
            m = db.one("SELECT id, text, payload FROM messages WHERE conversation_id = %s AND id > %s AND role = 'assistant' AND external_id IS NULL ORDER BY id LIMIT 1", (conv["id"], before["id"]))
            reply = m and {"id": m["id"], "text": m["text"], "payload": m["payload"]}
        elif not r["text"]:
            text = "Abhi main sirf text messages samajh sakta hoon. Kripya likh kar bhejein. / I can only read text messages for now."
            chat.add_message(conv["id"], "user", "[not a text message]", external_id=r["id"])
            db.run("UPDATE conversations SET last_user_at = now() WHERE id = %s", (conv["id"],))
            reply = None if conv["status"] == "human" else {"id": chat.add_message(conv["id"], "assistant", text), "text": text, "payload": {}}
        else:
            reply = chat.handle(conv["id"], r["text"], r["button"], external_id=r["id"])
        if reply:
            send_reply(r["phone"], reply)
        db.run("UPDATE wa_inbox SET done = true WHERE id = %s", (r["id"],))
        n += 1
    return n


def _post(phone: str, body: dict) -> str | None:
    """Message id, or None. Temporary errors are tried again, refused messages are not."""
    url = f"{settings.wa_graph_url}/{settings.wa_graph_version}/{settings.wa_phone_number_id}/messages"
    for attempt in range(3):
        try:
            r = _client.post(url, json={"messaging_product": "whatsapp", "recipient_type": "individual", "to": phone, **body}, headers={"Authorization": f"Bearer {settings.wa_access_token}"})
            if r.status_code < 300:
                return r.json()["messages"][0]["id"]
            log.warning("WhatsApp refused a %s message: %s %s", body.get("type"), r.status_code, r.text[:300])
            if r.status_code != 429 and r.status_code < 500:
                return None
        except httpx.ConnectError as e:
            log.warning("WhatsApp not reachable: %s", e)
        except (httpx.HTTPError, KeyError, ValueError) as e:
            log.warning("WhatsApp: no clear answer, not sent again (it may have arrived): %s", e)
            return None
        time.sleep(0.5 * 2 ** attempt)
    return None


cut = lambda s, n: s if len(s) <= n else s[:n - 1] + "…"


def text_of(phone: str, text: str) -> str | None:
    return _post(phone, {"type": "text", "text": {"body": text[:4096], "preview_url": False}})


def _image(phone: str, link: str, caption: str = "") -> str | None:
    if not re.search(r"\.(jpe?g|png)$", link, re.I):  # WhatsApp takes no WebP
        return None
    return _post(phone, {"type": "image", "image": {"link": link, **({"caption": caption[:1024]} if caption else {})}})


def caption_of(c: dict) -> str:
    size = [f"{c['bedrooms']} bedrooms" if c.get("bedrooms") else "", (f"max {c['guests']} guests" + (" per room" if c.get("per_room") else "")) if c.get("guests") else ""]
    return "\n".join(x for x in [f"*{c['name']}*", c["location"], " | ".join(s for s in size if s), ", ".join(c["amenities"]), c.get("highlight", ""), c["url"]] if x)


def send_reply(phone: str, reply: dict) -> None:
    p, text = reply["payload"], reply["text"]
    cards, quick = p.get("cards") or [], p.get("quick") or []
    for u in p.get("images") or []:
        _image(phone, u)
    for c in cards[:4]:
        if not (c["image"] and _image(phone, c["image"], caption_of(c))):
            text_of(phone, caption_of(c))
    choices = quick or [{"label": c["name"], "payload": f"prop:{c['id']}", "about": c["location"]} for c in cards]
    if quick and cards:
        choices = [{"label": c["name"], "payload": f"prop:{c['id']}", "about": c["location"]} for c in cards] + quick
    sent = None
    if choices and len(text) <= 1024:
        if len(choices) <= 3 and all(len(q["label"]) <= 20 for q in choices):
            act = {"type": "button", "body": {"text": text}, "action": {"buttons": [{"type": "reply", "reply": {"id": q["payload"][:256], "title": q["label"]}} for q in choices]}}
        else:
            act = {"type": "list", "body": {"text": text}, "action": {"button": "Options", "sections": [{"title": "Options", "rows": [
                {"id": q["payload"][:200], "title": cut(q["label"], 24), **({"description": cut(d, 72)} if (d := q.get("about") or (q["label"] if len(q["label"]) > 24 else "")) else {})} for q in choices[:10]]}]}}
        sent = _post(phone, {"type": "interactive", "interactive": act})
    if not sent:  # plain text always works
        extra = "\n".join(f"{i}. {q['label']}" for i, q in enumerate(choices[:10], 1))
        sent = text_of(phone, text + (f"\n\n{extra}" if extra else ""))
    db.run("UPDATE messages SET external_id = %s, delivery = %s WHERE id = %s", (sent, "sent" if sent else "failed", reply["id"]))


def person_reply(conv: dict, text: str) -> tuple[str | None, str]:
    """A person of the team writes. Free text only within 24 hours of the customer's last message, else the approved template."""
    last = conv["last_user_at"]
    if last and datetime.now(timezone.utc) - last < timedelta(hours=23, minutes=55):
        i = text_of(conv["external_id"], text)
    elif settings.wa_template:
        i = _post(conv["external_id"], {"type": "template", "template": {"name": settings.wa_template, "language": {"code": settings.wa_template_lang},
                  "components": [{"type": "body", "parameters": [{"type": "text", "text": re.sub(r"\s+", " ", text)[:900]}]}]}})
    else:
        return None, "WhatsApp allows free messages only within 24 hours of the customer's last message, and no template is set (WA_TEMPLATE)."
    return i, "" if i else "WhatsApp did not accept the message."
