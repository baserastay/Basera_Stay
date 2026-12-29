"""Only the key changes: the right company, model, address and format follow from it."""
import json

import pytest
from conftest import settings

from app import knowledge, llm, site

SCHEMA = {"type": "object", "properties": {"guests": {"type": ["integer", "null"]}}, "required": ["guests"], "additionalProperties": False}


@pytest.mark.parametrize("key, name, model, path", [
    ("sk-proj-abc", "OpenAI", "gpt-6-luna", "/openai/chat/completions"),
    ("sk-ant-api03-abc", "Claude", "claude-haiku-5-5", "/claude/messages"),
    ("AIzaabc", "Gemini", "gemini-3.5-flash-lite", "/gemini/chat/completions"),
    ("AQ.abc", "Gemini", "gemini-3.5-flash-lite", "/gemini/chat/completions"),
])
def test_key_decides(web, monkeypatch, key, name, model, path):
    monkeypatch.setattr(settings, "llm_api_key", key)
    web.model.update(text=" Namaste ", json={"guests": 15})
    used = {"in": 0, "out": 0}
    mark = llm.usage.set(used)
    assert llm.provider().name == name and llm.chat("s", "u") == "Namaste" and llm.chat("s", "u", SCHEMA) == {"guests": 15}
    llm.usage.reset(mark)
    assert [(p["path"], p["model"], p["headers"]["Authorization"]) for p in web.prompts] == [(path, model, f"Bearer {key}")] * 2
    assert used == {"in": 200, "out": 20} and llm.cost(used) > 0


@pytest.mark.parametrize("key", ["sk-proj-abc", "sk-ant-abc", "AIzaabc"])
def test_whole_chat_with_every_company(web, customer, monkeypatch, key):
    monkeypatch.setattr(settings, "llm_api_key", key)
    customer.tap("prop:22")
    web.model["text"] = "Ji bilkul! Pool 25 × 45 ft ka hai. Kis date ke liye chahiye?"
    assert customer.say("Pool ka size kya hai?") == web.model["text"]
    web.model["text"] = "Pool 90 ft ka hai!"
    assert "25 × 45" in customer.say("Pool ka size kya hai?")


def test_forgotten_model_name_does_not_stop_the_bot(web, monkeypatch):
    monkeypatch.setattr(settings, "llm_model", "gpt-6.2-sol")
    monkeypatch.setattr(settings, "llm_api_key", "sk-abc")
    assert llm.model() == "gpt-6.2-sol"
    monkeypatch.setattr(settings, "llm_api_key", "sk-ant-abc")
    assert llm.model() == "claude-haiku-5-5"


def test_older_name_unknown_key_and_other_service(web, monkeypatch):
    assert llm.provider() is None and not llm.on() and llm.problem() == ""
    monkeypatch.setattr(settings, "openai_api_key", "sk-old")
    assert llm.provider().name == "OpenAI"
    monkeypatch.setattr(settings, "llm_api_key", "xyz")
    assert not llm.on() and llm.chat("s", "u") is None and "not recognised" in llm.problem() and "xyz" not in llm.problem()
    monkeypatch.setattr(settings, "llm_provider", "Gemini")
    assert llm.provider().name == "Gemini"
    monkeypatch.setattr(settings, "llm_provider", "")
    monkeypatch.setattr(settings, "llm_base_url", web.url + "/other")
    monkeypatch.setattr(settings, "llm_model", "claude-like")
    web.model["text"] = "ok"
    assert llm.chat("s", "u") == "ok" and web.prompts[-1]["path"] == "/other/chat/completions" and web.prompts[-1]["model"] == "claude-like" and not llm.embed_key()


def test_search_by_meaning_needs_an_openai_key(web, monkeypatch):
    monkeypatch.setattr(settings, "llm_api_key", "sk-ant-abc")
    site.sync(0)
    assert knowledge.embed_missing() == 0 and knowledge.search("Pool ka size", "22")  # the word search goes on
    monkeypatch.setattr(settings, "embed_api_key", "sk-abc")
    assert knowledge.embed_missing() > 0


def test_wrong_key_shows_in_admin_and_rules_answer(web, customer, monkeypatch):
    monkeypatch.setattr(settings, "llm_api_key", "sk-ant-secret")
    web.model_status = 401
    customer.tap("prop:22")
    assert "25 × 45" in customer.say("Pool ka size kya hai?")
    assert "refused" in llm.problem() and "secret" not in llm.problem()


def test_claude_refusal_or_cut_off(web, monkeypatch):
    monkeypatch.setattr(settings, "llm_api_key", "sk-ant-abc")
    web.model["text"] = "half an ans"
    for stop in ("max_tokens", "refusal"):
        web.stop = stop
        assert llm.chat("s", "u") is None
    assert "format" not in json.dumps(web.prompts[0].get("output_config", {}))
