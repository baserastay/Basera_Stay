"""Tests use their own database (TEST_DATABASE_URL) and a stand-in for the website with its real public data (website.json)."""
import copy
import json
import os
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

DB = os.environ.get("TEST_DATABASE_URL", "postgresql://localhost:5432/basera_ai_test")
assert DB.rsplit("/", 1)[-1].endswith("_test"), "Tests empty the database: its name must end in _test"


class Site:
    """GET /api/content, POST /api/v1/enquiries, login, and WhatsApp's and OpenAI's addresses"""

    def __init__(self):
        self.reset()
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a): pass

            def _send(self, code, d):
                b = json.dumps(d).encode()
                self.send_response(code)
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)

            def do_GET(self):
                if self.path == "/api/content":
                    return self._send(200, outer.content) if outer.up else self._send(503, {})
                role = {"Bearer admin-token": "admin", "Bearer viewer-token": "viewer"}.get(self.headers.get("Authorization"))
                self._send(200, {"data": {"name": role, "role": role} if role else None})

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if self.path.endswith("/enquiries"):
                    if outer.enquiry_status == 201:
                        outer.enquiries.append(body)
                    return self._send(outer.enquiry_status, {"error": "no"})
                if self.path.endswith("/auth/login"):
                    if body["password"] != "right":
                        return self._send(401, {"error": "Wrong password"})
                    return self._send(200, {"data": {"token": f"{body['login']}-token", "user": {"name": body["login"], "role": body["login"]}}})
                if self.path == "/claude/messages":  # Claude's own format
                    outer.prompts.append(body | {"headers": dict(self.headers), "path": self.path})
                    out = outer.answer(body.get("output_config", {}).get("format", {}).get("schema"))
                    if out is None:
                        return self._send(outer.model_status, {})
                    return self._send(200, {"stop_reason": outer.stop, "content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": out if isinstance(out, str) else json.dumps(out)}],
                                            "usage": {"input_tokens": 100, "output_tokens": 10}})
                if self.path.endswith("/messages"):
                    outer.whatsapp.append(body)
                    return self._send(200, {"messages": [{"id": f"wamid.out{len(outer.whatsapp)}"}]})
                if self.path.endswith("/chat/completions"):
                    outer.prompts.append(body | {"headers": dict(self.headers), "path": self.path})
                    out = outer.answer(body.get("response_format", {}).get("json_schema", {}).get("schema"))
                    if out is None:
                        return self._send(outer.model_status, {})
                    return self._send(200, {"choices": [{"message": {"content": out if isinstance(out, str) else json.dumps(out)}}], "usage": {"prompt_tokens": 100, "completion_tokens": 10}})
                if self.path.endswith("/embeddings"):
                    # one direction per meaning: enough to prove that vectors are stored, searched and joined
                    vec = lambda s: [1.0 if w in s.lower() else 0.0 for w in ("cook", "kitchen", "dog", "pet", "zzz")] + [0.05]
                    return self._send(200, {"data": [{"index": i, "embedding": vec(s)} for i, s in enumerate(body["input"])]})
                self._send(404, {})
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def reset(self):
        self.content = copy.deepcopy(json.loads((Path(__file__).parent / "website.json").read_text()))
        self.model_status, self.stop = 500, "end_turn"
        self.up, self.enquiry_status, self.enquiries, self.whatsapp, self.prompts, self.model = True, 201, [], [], [], {}

    def answer(self, schema):
        """model["text"] is what the model writes to the customer, with model["extra"] beside it; model["json"] what it reads from a message"""
        if not schema:
            return self.model.get("text")
        if "reply" in schema["properties"]:
            return self.model.get("text") and {"basis": ["swimming pool", "kitchen", "complimentary breakfast"], "reply": self.model["text"], "answered": True, "asks_next": True, "show": [], "suggestions": [], **self.model.get("extra", {})}
        return self.model.get("json")

    def prop(self, pid):
        return next(p for p in self.content["properties"] if p["id"] == pid)


fake = Site()
os.environ.update(DATABASE_URL=DB, SITE_API_URL=fake.url, SITE_URL="https://baserastay.in", OPENAI_API_KEY="", LLM_API_KEY="", LLM_MODEL="", LLM_PROVIDER="", EMBED_API_KEY="", RERANK_MODEL="", COOKIE_SECURE="false", ALLOWED_ORIGINS="https://baserastay.in",
                  WA_PHONE_NUMBER_ID="111", WA_ACCESS_TOKEN="t", WA_APP_SECRET="secret", WA_VERIFY_TOKEN="verify", WA_GRAPH_URL=fake.url, EMBED_BASE_URL=fake.url, LLM_BASE_URL="", WA_TEMPLATE="", SYNC_SECRET="sync")

from app import admin, chat, db, knowledge, llm, main, policy, site  # noqa: E402
from app.config import settings  # noqa: E402


@pytest.fixture
def web(monkeypatch):
    fake.reset()
    db.connect()
    db.run("TRUNCATE conversations, messages, properties, chunks, config, config_history, quotes, holds, handoffs, wa_inbox, traces, audit CASCADE")
    site.forget()
    knowledge.reset()
    main._hits.clear()
    admin._seen.clear()
    llm._fails, llm._pause_until = 0, 0
    llm.last_error = ""
    for k in ("llm_api_key", "openai_api_key", "embed_api_key", "llm_model", "llm_provider", "llm_base_url"):
        monkeypatch.setattr(settings, k, "")
    monkeypatch.setattr(llm, "PROVIDERS", {k: replace(p, url=fake.url + "/" + k) for k, p in llm.PROVIDERS.items()})
    monkeypatch.setattr(site, "FRESH", 0)
    site.sync(0)
    return fake


@pytest.fixture(scope="session", autouse=True)
def hang_up():
    yield
    db.close()


class Customer:
    def __init__(self):
        self.token, self.conv = chat.new_web_session()
        self.id = self.conv["id"]

    def say(self, text, payload=""):
        self.last = chat.handle(self.id, text, payload)
        return self.last["text"] if self.last else None

    def tap(self, payload):
        return self.say(payload, payload)

    @property
    def cards(self):
        return [c["id"] for c in self.last["payload"].get("cards", [])]

    @property
    def state(self):
        return db.one("SELECT state FROM conversations WHERE id = %s", (self.id,))["state"]

    @property
    def quote(self):
        return db.one("SELECT * FROM quotes WHERE conversation_id = %s ORDER BY created_at DESC LIMIT 1", (self.id,))


@pytest.fixture
def customer(web):
    return Customer()


@pytest.fixture
def setup():
    """setup('22', pricing={...}, negotiation={...})"""
    def save(pid, **kw):
        key = f"property:{pid}" if pid != "global" else "global"
        model = policy.GlobalConfig if pid == "global" else policy.PropertyConfig
        value, version = policy.load(key)
        policy.save(key, model(**{**value, **kw}), version, "test")
        site.sync(0)
    return save


@pytest.fixture
def new_customer(web):
    return Customer
