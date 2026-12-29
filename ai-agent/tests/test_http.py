"""Web server: sessions, WhatsApp webhook, admin rights."""
import hashlib
import hmac
import json

import pytest
from fastapi.testclient import TestClient

from app import chat, db, main, whatsapp
from app.config import settings
from test_chat import PRICE, STAY, to_quote


@pytest.fixture
def http(web, monkeypatch):
    monkeypatch.setattr(main, "_every", lambda *a, **k: None)
    monkeypatch.setattr(main.db, "close", lambda: None)
    with TestClient(main.app) as c:
        yield c


def events(r):
    return [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]


def test_chat_and_isolation(http):
    a, b = (http.post("/chat/session").json()["token"] for _ in range(2))
    r = http.post("/chat/messages", json={"text": "Hi, farmhouse chahiye"}, headers={"X-Chat-Token": a})
    assert "location" in events(r)[-1]["text"]
    assert len(http.get("/chat/messages", headers={"X-Chat-Token": a}).json()["messages"]) == 2
    assert http.get("/chat/messages", headers={"X-Chat-Token": b}).json()["messages"] == []
    assert http.get("/chat/messages", headers={"X-Chat-Token": "x"}).status_code == 401
    assert http.post("/chat/messages", json={"text": "x" * 3000}, headers={"X-Chat-Token": a}).status_code == 422
    assert http.delete("/chat/session", headers={"X-Chat-Token": a}).status_code == 200
    assert not db.rows("SELECT 1 FROM messages")


def test_rate_limit(http):
    t = {"X-Chat-Token": http.post("/chat/session").json()["token"]}
    codes = [http.post("/chat/messages", json={"text": "hi"}, headers=t).status_code for _ in range(22)]
    assert codes[:20] == [200] * 20 and codes[-1] == 429


def test_someone_elses_quote(web, new_customer, setup):
    setup("22", **PRICE)
    a, b = new_customer(), new_customer()
    to_quote(a), to_quote(b)
    db.run("UPDATE conversations SET state = state || jsonb_build_object('quote_id', %s::text) WHERE id = %s", (str(a.quote["id"]), b.id))
    b.say("10000 kar do")
    assert a.quote["rounds"] == 0


def hook(http, *messages, secret="secret", statuses=()):
    body = json.dumps({"entry": [{"changes": [{"value": {"metadata": {"phone_number_id": "111"}, "messages": list(messages), "statuses": list(statuses)}}]}]}).encode()
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return http.post("/whatsapp/webhook", content=body, headers={"X-Hub-Signature-256": sig})


def text(i, body, phone="919812345678"):
    return {"id": i, "from": phone, "type": "text", "text": {"body": body}}


def test_whatsapp(http, web):
    assert http.get("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42").text == "42"
    assert http.get("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42").status_code == 403
    assert hook(http, text("w0", "hi"), secret="wrong").status_code == 403
    assert hook(http, text("w1", "Gurgaon mein farmhouse chahiye 15 log")).status_code == 200
    hook(http, text("w1", "Gurgaon mein farmhouse chahiye 15 log"))  # sent twice by WhatsApp
    assert whatsapp.work_inbox() == 1 and whatsapp.work_inbox() == 0
    kinds = [m["type"] for m in web.whatsapp]
    assert kinds == ["image", "image", "interactive"] and web.whatsapp[0]["image"]["link"].endswith(".jpg")
    act = web.whatsapp[-1]["interactive"]
    assert act["type"] == "button" and [b["reply"]["id"] for b in act["action"]["buttons"]] == ["prop:1", "prop:22"]
    hook(http, {"id": "w2", "from": "919812345678", "type": "interactive", "interactive": {"type": "button_reply", "button_reply": {"id": "prop:22", "title": "Hero Farm"}}})
    whatsapp.work_inbox()
    s = db.one("SELECT state FROM conversations WHERE channel = 'whatsapp'")["state"]
    assert s["property_id"] == "22" and s["phone"] == "+919812345678"
    out = db.one("SELECT external_id FROM messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 1")["external_id"]
    hook(http, statuses=[{"id": out, "status": "read"}]), hook(http, statuses=[{"id": out, "status": "delivered"}])
    assert db.one("SELECT delivery FROM messages WHERE external_id = %s", (out,))["delivery"] == "read"


def test_whatsapp_limits(web, new_customer):
    c = new_customer()
    q = [{"label": f"A rather long option number {i}", "payload": f"prop:{i}"} for i in range(14)]
    whatsapp.send_reply("91", {"id": 1, "text": "Pick", "payload": {"quick": q}})
    rows = web.whatsapp[-1]["interactive"]["action"]["sections"][0]["rows"]
    assert len(rows) == 10 and all(len(r["title"]) <= 24 for r in rows)
    assert c


def login(http, who):
    assert http.post("/admin/api/login", json={"login": who, "password": "wrong"}).status_code == 401
    assert http.post("/admin/api/login", json={"login": who, "password": "right"}).status_code == 200


def test_admin_rights(http):
    assert http.get("/admin/api/overview").status_code == 401
    login(http, "viewer")
    assert http.get("/admin/api/overview").status_code == 200
    v = http.get("/admin/api/config/global").json()
    assert http.put("/admin/api/config/global", json={"value": v["value"], "version": 0}).status_code == 403
    login(http, "admin")
    assert http.put("/admin/api/config/global", json={"value": v["value"], "version": 0}, headers={"Origin": "https://evil.example"}).status_code == 403
    assert http.put("/admin/api/config/global", json={"value": v["value"], "version": 0}).json()["version"] == 1
    assert http.put("/admin/api/config/global", json={"value": v["value"], "version": 0}).status_code == 409
    assert http.put("/admin/api/config/property:22", json={"value": {"pricing": {"weekday": -1}}, "version": 0}).status_code == 400
    assert http.put("/admin/api/config/property:999", json={"value": {}, "version": 0}).status_code == 404


def test_special_price_and_takeover(http, new_customer, setup):
    setup("22", **PRICE)
    c = new_customer()
    to_quote(c)
    login(http, "admin")
    assert http.post(f"/admin/api/quotes/{c.quote['id']}/approve", json={"total": 11000}).json()["ok"]
    assert "₹11,000" in chat.history(c.id)[-1]["text"]
    c.tap("book"), c.say("Rahul")
    assert "₹11,000" in c.say("9876543210")  # below the agent's own limit, because an admin approved it
    http.post(f"/admin/api/conversations/{c.id}/reply", json={"text": "Main Amit, Basera se"})
    assert c.say("hello?") is None  # a person is talking: the agent is quiet
    http.post(f"/admin/api/conversations/{c.id}/act", json={"action": "release"})
    assert c.say("hello?")
    assert http.get(f"/admin/api/conversations/{c.id}").status_code == 200 and http.get("/admin/api/conversations/x").status_code == 404
    assert http.get("/admin/api/conversations?attention=true").status_code == 200


def test_whatsapp_24_hours(http, web):
    hook(http, text("w9", "hi")), whatsapp.work_inbox()
    cid = db.one("SELECT id FROM conversations WHERE channel = 'whatsapp'")["id"]
    login(http, "admin")
    assert http.post(f"/admin/api/conversations/{cid}/reply", json={"text": "Namaste"}).status_code == 200
    db.run("UPDATE conversations SET last_user_at = now() - interval '2 days'")
    assert http.post(f"/admin/api/conversations/{cid}/reply", json={"text": "Namaste"}).status_code == 400


def test_teaching_in_admin(http, new_customer):
    http.post("/admin/api/login", json={"login": "admin", "password": "right"})
    c = new_customer()
    c.tap("prop:22")
    c.say("DJ milega?")
    assert [x["question"] for x in http.get("/admin/api/unanswered").json()] == ["DJ milega?"]
    jbl = next(x["text"] for x in http.get("/admin/api/knowledge/22").json() if "JBL" in x["text"])
    v = http.get("/admin/api/config/property:22").json()
    v["value"].update(facts=[{"label": "DJ", "value": "DJ raat 11 baje tak"}, {"label": "Speaker", "value": "Sony 200 hai"}], skip=[jbl])
    assert http.put("/admin/api/config/property:22", json={"value": v["value"], "version": v["version"]}).status_code == 200
    assert http.get("/admin/api/unanswered").json() == []  # answered now
    found = http.post("/admin/api/ask", json={"property_id": "22", "question": "Speaker kaisa hai?"}).json()
    assert found[0] == {"text": "Speaker: Sony 200 hai", "own": True, "visibility": "public"} and not any("JBL" in x["text"] for x in found)
    assert "Sony 200" in c.say("Speaker kaisa hai?") and "JBL" not in c.last["text"]
    assert [x["used"] for x in http.get("/admin/api/knowledge/22").json() if "JBL" in x["text"]] == [False]
    assert any("JBL" in x["text"] for x in http.post("/admin/api/ask", json={"property_id": "1", "question": "speaker"}).json())  # only that farm


def test_first_screen_has_a_photo_of_each_kind(http):
    d = http.get("/chat/config").json()
    assert "farmhouse" in [t["kind"] for t in d["tiles"]] and all(t["image"].startswith("https://") for t in d["tiles"])
