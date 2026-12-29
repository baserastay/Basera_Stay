"""One message in, one reply out: loads the conversation, runs the agent, saves state, messages and a trace."""
import hashlib
import logging
import secrets
import threading
import time
from collections import defaultdict

from psycopg.types.json import Jsonb

from . import agent, db, llm, site
from .config import settings

log = logging.getLogger("agent.chat")
_locks: dict[str, threading.Lock] = defaultdict(threading.Lock)  # one message of a conversation at a time (run ONE server process)
SORRY = "Abhi kuch technical dikkat aa rahi hai. Kripya thodi der mein dobara try karein. / Something went wrong, please try again shortly."


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_web_session() -> tuple[str, dict]:
    token = secrets.token_urlsafe(32)
    return token, db.one("INSERT INTO conversations (channel, external_id) VALUES ('web', %s) RETURNING *", (hash_token(token),))


def web_session(token: str) -> dict | None:
    return db.one("SELECT * FROM conversations WHERE channel = 'web' AND external_id = %s", (hash_token(token),)) if token else None


def wa_session(phone: str) -> dict:
    return db.one("""INSERT INTO conversations (channel, external_id, state) VALUES ('whatsapp', %s, %s)
                     ON CONFLICT (channel, external_id) DO UPDATE SET updated_at = now() RETURNING *""", (phone, Jsonb({"phone": "+" + phone})))


def add_message(conv, role: str, text: str, payload: dict | None = None, external_id: str | None = None) -> int:
    return db.one("INSERT INTO messages (conversation_id, role, text, payload, external_id) VALUES (%s, %s, %s, %s, %s) RETURNING id",
                  (conv, role, text, Jsonb(payload or {}), external_id))["id"]


def history(conv, after: int = 0, limit: int = 60) -> list[dict]:
    rows = db.rows("SELECT id, role, text, payload, delivery, created_at FROM messages WHERE conversation_id = %s AND id > %s ORDER BY id DESC LIMIT %s", (conv, after, limit))
    return [{**r, "created_at": r["created_at"].isoformat()} for r in reversed(rows)]


def handle(conv_id, text: str, payload: str = "", external_id: str | None = None, on_step=None) -> dict | None:
    """The reply as {id, text, cards, images, quick, ask}. None = a person has taken over this conversation."""
    conv_id = str(conv_id)
    with _locks[conv_id]:
        conv = db.one("SELECT * FROM conversations WHERE id = %s", (conv_id,))
        if not conv:
            return None
        add_message(conv_id, "user", text, {"payload": payload} if payload else None, external_id)
        db.run("UPDATE conversations SET last_user_at = now(), updated_at = now() WHERE id = %s", (conv_id,))
        if conv["status"] == "human":
            db.run("UPDATE conversations SET needs_attention = 'New message' WHERE id = %s", (conv_id,))
            return None
        at, use, error = time.perf_counter(), {"in": 0, "out": 0}, ""
        mark = llm.usage.set(use)
        t = agent.Turn(conv=conv_id, channel=conv["channel"], text=text, payload=payload, s=dict(conv["state"]), approved=conv["approved_fields"], on_step=on_step)
        try:
            if len(text) > 1000 and not payload:
                t.text = text[:1000]
            agent.run(t)
            state = t.s
        except site.SiteDown as e:
            error, state = f"site down: {e}", conv["state"]
            t.reply = "Abhi property details load nahi ho pa rahi. Thodi der mein dobara message karein. / I cannot load our property details right now. Please try again in a few minutes."
            t.cards, t.quick, t.ask, t.images = [], [], "", []
        except Exception as e:
            log.exception("Turn failed")
            error, state, t.reply = f"{type(e).__name__}: {e}"[:500], conv["state"], SORRY
            t.cards, t.quick, t.ask, t.images = [], [], "", []
        finally:
            llm.usage.reset(mark)
        rich = {k: v for k, v in {"cards": t.cards, "images": t.images, "quick": t.quick, "ask": t.ask}.items() if v}
        mid = add_message(conv_id, "assistant", t.reply, rich)
        cost = llm.cost(use)
        with db.tx() as c:
            c.execute("UPDATE conversations SET state = %s, needs_attention = CASE WHEN %s <> '' THEN %s ELSE needs_attention END WHERE id = %s", (Jsonb(state), t.attention, t.attention, conv_id))
            c.execute("""INSERT INTO traces (conversation_id, channel, user_text, reply, intent, steps, chunks, model, tokens_in, tokens_out, cost_usd, ms, error)
                         VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                      (conv_id, conv["channel"], text, t.reply, t.h.intent, Jsonb(t.steps), Jsonb(t.chunks), llm.model() if use["in"] else "",
                       use["in"], use["out"], cost, int((time.perf_counter() - at) * 1000), error))
        return {"id": mid, "role": "assistant", "text": t.reply, "payload": rich}


def clean_up() -> None:
    """Privacy: conversations nobody wrote in for RETENTION_DAYS are deleted with everything in them."""
    db.run("DELETE FROM conversations WHERE updated_at < now() - make_interval(days => %s)", (settings.retention_days,))
    db.run("DELETE FROM wa_inbox WHERE done AND at < now() - interval '7 days'")
    db.run("DELETE FROM holds WHERE expires_at < now() - interval '7 days'")
