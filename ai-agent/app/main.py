"""Web server: website chat, WhatsApp webhook, admin. Start: uvicorn app.main:app --port 8100 (ONE process)"""
import hmac
import json
import logging
import queue
import threading
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from . import admin, booking, chat, db, policy, site, whatsapp
from .config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("agent.main")
STATIC = Path(__file__).parent.parent / "static"
wake, stop = threading.Event(), threading.Event()


def _every(seconds: float, name: str, job, bell: threading.Event | None = None):
    def loop():
        while not stop.is_set():
            try:
                job()
            except site.SiteDown as e:
                log.warning("%s: the website's API cannot be read: %s", name, e)
            except Exception:
                log.exception("%s failed", name)
            if bell:
                bell.wait(seconds)
                bell.clear()
            else:
                stop.wait(seconds)
    threading.Thread(target=loop, name=name, daemon=True).start()


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.connect()
    stop.clear()
    _every(30, "sync", site.sync)
    _every(10, "handoffs", booking.send_handoffs)
    _every(3600, "clean-up", chat.clean_up)
    if settings.wa_on:
        _every(5, "whatsapp", whatsapp.work_inbox, wake)
    yield
    stop.set()
    wake.set()
    db.close()


app = FastAPI(title="Basera AI agent", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.allowed_origins.split(",") if o.strip()], allow_methods=["GET", "POST", "DELETE"], allow_headers=["Content-Type", "X-Chat-Token"])
app.include_router(admin.router)
_hits: dict[str, deque] = {}
_hlock = threading.Lock()


def limit(key: str, n: int, seconds: int) -> None:
    now = time.monotonic()
    with _hlock:
        if len(_hits) > 20_000:
            _hits.clear()
        q = _hits.setdefault(key, deque())
        while q and q[0] < now - seconds:
            q.popleft()
        if len(q) >= n:
            raise HTTPException(429, "Too many messages. Please wait a minute.")
        q.append(now)


@app.middleware("http")
async def safety(req: Request, call_next):
    if int(req.headers.get("content-length") or 0) > 1_000_000:
        return JSONResponse({"detail": "Too large"}, 413)
    # admin changes only from our own page (the cookie is SameSite=Strict as well)
    if req.url.path.startswith("/admin/api") and req.method != "GET" and (o := req.headers.get("origin")) and o.split("://")[-1] != req.headers.get("host"):
        return JSONResponse({"detail": "This request came from another website"}, 403)
    r = await call_next(req)
    r.headers["X-Content-Type-Options"] = "nosniff"
    if req.url.path.startswith("/admin"):
        r.headers.update({"Cache-Control": "no-store", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex",
                          "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' https: data:; frame-ancestors 'none'"})
    return r


@app.exception_handler(Exception)
async def crash(_req: Request, exc: Exception):
    log.error("Unhandled: %r", exc)
    return JSONResponse({"detail": "Something went wrong. Please try again."}, 500)


# ---------------------------------------------------------------- website chat

class Message(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=2000)
    payload: str = Field("", max_length=200)


def ip(req: Request) -> str:
    return req.client.host if req.client else "?"


def session(x_chat_token: str = Header("", max_length=100)) -> dict:
    c = chat.web_session(x_chat_token)
    if not c:
        raise HTTPException(401, "Session expired")
    return c


@app.post("/chat/session")
def start(req: Request):
    limit(f"new:{ip(req)}", 20, 3600)
    if not policy.global_config().enabled:
        raise HTTPException(503, "The chat is switched off")
    return {"token": chat.new_web_session()[0]}


@app.get("/chat/config")
def config():
    g = policy.global_config()
    return {"enabled": g.enabled, "welcome": g.welcome, "tiles": tiles(g)}


def tiles(g: policy.GlobalConfig) -> list[dict]:
    """One photo for each kind of place there is, for the first screen of the chat"""
    try:
        props = site.properties()
    except site.SiteDown:
        return []
    found = {}
    for p in props.values():
        img = p.raw.get("coverImage") or next(iter(p.raw.get("images") or []), "")
        if p.kind not in found and img and not img.endswith((".mp4", ".webm", ".mov")) and policy.visibility_of("images", policy.property_config(p.id), g) == "public":
            found[p.kind] = site.media(img)
    return [{"kind": k, "image": found[k]} for k in ("farmhouse", "airbnb", "hotel") if found.get(k)]


@app.get("/chat/messages")
def messages(req: Request, after: int = 0, c: dict = Depends(session)):
    limit(f"read:{ip(req)}", 120, 60)
    return {"status": c["status"], "messages": [{k: m[k] for k in ("id", "role", "text", "payload")} for m in chat.history(c["id"], after)]}


@app.post("/chat/messages")
def send(b: Message, req: Request, c: dict = Depends(session)):
    """Server-sent events: "typing" at once, each "step" as it starts, then the checked reply. Text is sent only after the guard has read all of it."""
    limit(f"say:{ip(req)}", 60, 300)
    limit(f"conv:{c['id']}", 20, 60)

    def events():
        yield "event: typing\ndata: {}\n\n"
        steps: queue.Queue = queue.Queue()

        def work():
            try:
                steps.put(("message", chat.handle(c["id"], b.text, b.payload, on_step=lambda name: steps.put(("step", name))) or {"human": True}))
            except Exception:
                log.exception("Chat failed")
                steps.put(("error", {"text": chat.SORRY}))
        threading.Thread(target=work, daemon=True).start()
        while True:
            kind, data = steps.get()
            yield f"event: {kind}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
            if kind != "step":
                return
    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"})  # no-transform: gzip on the way would hold the steps back


class Feedback(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: int
    good: bool


@app.post("/chat/feedback")
def feedback(b: Feedback, req: Request, c: dict = Depends(session)):
    limit(f"say:{ip(req)}", 60, 300)
    db.run("UPDATE messages SET payload = payload || jsonb_build_object('good', %s::boolean) WHERE id = %s AND conversation_id = %s AND role = 'assistant'", (b.good, b.id, c["id"]))
    return {"ok": True}


@app.delete("/chat/session")
def forget(c: dict = Depends(session)):
    db.run("DELETE FROM conversations WHERE id = %s", (c["id"],))
    return {"ok": True}


# ---------------------------------------------------------------- WhatsApp, sync, pages

@app.get("/whatsapp/webhook")
def verify(req: Request):
    q = req.query_params
    if settings.wa_on and q.get("hub.mode") == "subscribe" and hmac.compare_digest(q.get("hub.verify_token", "").encode(), settings.wa_verify_token.encode()):
        return PlainTextResponse(q.get("hub.challenge", ""))
    raise HTTPException(403, "Wrong verify token")


@app.post("/whatsapp/webhook")
async def webhook(req: Request):
    body = await req.body()
    if not settings.wa_on or not whatsapp.signed(body, req.headers.get("x-hub-signature-256", "")):
        raise HTTPException(403, "Bad signature")
    from starlette.concurrency import run_in_threadpool
    try:
        data = json.loads(body)
    except ValueError:
        raise HTTPException(400, "Not JSON") from None
    await run_in_threadpool(whatsapp.receive, data)
    wake.set()
    return {"ok": True}


@app.post("/internal/sync")
def sync_now(x_sync_secret: str = Header("")):
    if not settings.sync_secret or not hmac.compare_digest(x_sync_secret.encode(), settings.sync_secret.encode()):
        raise HTTPException(403, "Wrong secret")
    try:
        return site.sync(0)
    except site.SiteDown as e:
        raise HTTPException(502, str(e)) from None


@app.get("/health")
def health():
    db.one("SELECT 1")
    return {"status": "ok", "site": "down" if site.last_error else "up"}


def _page(name: str, kind: str):
    return FileResponse(STATIC / name, media_type=kind, headers={"Cache-Control": "no-cache"})


@app.get("/widget.js")
def widget():
    return _page("widget.js", "text/javascript")


@app.get("/jost.woff2")
def font():
    return FileResponse(STATIC / "jost.woff2", media_type="font/woff2", headers={"Cache-Control": "public, max-age=2592000"})


@app.get("/admin")
def admin_page():
    return _page("admin.html", "text/html")


@app.get("/designs")
def designs():
    """Six looks for the chat to choose from; can go once one is chosen"""
    return _page("designs.html", "text/html")


@app.get("/demo")
def demo():
    return _page("demo.html", "text/html")
