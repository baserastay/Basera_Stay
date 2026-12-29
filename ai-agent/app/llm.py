"""The AI model. Only the key decides who answers: OpenAI, Claude or Gemini is recognised from LLM_API_KEY, with a fitting model and price.
Without a key, or when a call fails, callers go on with the built-in rules.
Check a new key: .venv/bin/python -m app.llm"""
import contextvars
import json
import logging
import time
from dataclasses import dataclass

import httpx

from .config import settings

log = logging.getLogger("agent.llm")
usage: contextvars.ContextVar[dict | None] = contextvars.ContextVar("usage", default=None)
_client = httpx.Client(timeout=httpx.Timeout(12, connect=4))
_fails, _pause_until = 0, 0.0
last_error = ""  # shown in Admin, so a wrong key does not go unnoticed


@dataclass(frozen=True)
class Provider:
    name: str
    url: str
    model: str
    price: tuple[float, float]  # USD per 1M tokens (input, output) of that model
    keys: tuple[str, ...]  # how its keys begin
    models: tuple[str, ...]  # how its model names begin
    effort: str = ""  # little thinking: a chat has to answer fast


# Order matters: "sk-ant-" before "sk-". A new model of the same company only needs LLM_MODEL in .env.
PROVIDERS = {
    "claude": Provider("Claude", "https://api.anthropic.com/v1", "claude-haiku-5-5", (0.10, 0.50), ("sk-ant-",), ("claude",), "low"),
    "openai": Provider("OpenAI", "https://api.openai.com/v1", "gpt-6-luna", (0.10, 0.50), ("sk-",), ("gpt", "o1", "o3", "o4", "chatgpt"), "low"),
    "gemini": Provider("Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-3.5-flash-lite", (0.30, 2.50), ("AIza", "AQ."), ("gemini",)),
}


def key() -> str:
    return (settings.llm_api_key or settings.openai_api_key).strip()


def provider() -> Provider | None:
    """None = no key, or a key nobody here knows (then LLM_PROVIDER says whose it is)"""
    if not key():
        return None
    if settings.llm_provider:
        return PROVIDERS.get(settings.llm_provider.strip().lower())
    if settings.llm_base_url:  # any other service that speaks OpenAI's format
        return PROVIDERS["openai"]
    return next((p for p in PROVIDERS.values() if key().startswith(p.keys)), None)


def model() -> str:
    """LLM_MODEL, unless it belongs to another company than the key: after changing only the key the bot must still answer."""
    p, m = provider(), settings.llm_model.strip()
    if not p:
        return ""
    if m and not settings.llm_base_url and any(m.lower().startswith(o.models) for o in PROVIDERS.values() if o is not p):
        return p.model
    return m or p.model


def cost(used: dict) -> float:
    p = provider()
    if not p:
        return 0.0
    # the price of a model chosen by hand is not known here: LLM_PRICE_IN / LLM_PRICE_OUT, else the usual one as an estimate
    a, b = settings.llm_price_in, settings.llm_price_out
    return (used["in"] * (p.price[0] if a is None else a) + used["out"] * (p.price[1] if b is None else b)) / 1e6


def problem() -> str:
    """For Admin: why a key that is there is not used"""
    if key() and not provider():
        return "The key in LLM_API_KEY is not recognised. Set LLM_PROVIDER to openai, claude or gemini."
    return last_error if key() else ""


def on() -> bool:
    return provider() is not None and time.monotonic() >= _pause_until


def _failed(what: str) -> None:
    """After 3 failed calls in a row the model is left alone for a minute."""
    global _fails, _pause_until, last_error
    last_error = what
    log.warning("AI model: %s", what)
    _fails += 1
    if _fails >= 3:
        _fails, _pause_until = 0, time.monotonic() + 60


def _post(url: str, body: dict, headers: dict) -> dict | None:
    """None = did not work. One retry when the service is busy or cannot be reached."""
    global _fails, last_error
    why = ""
    for attempt in range(2):
        try:
            r = _client.post(url, json=body, headers=headers)
            if r.status_code in (429, 500, 502, 503, 504, 529) and attempt == 0:
                time.sleep(0.6)
                continue
            if r.is_error:
                why = {401: "the key was refused (401)", 403: "the key may not use this (403)", 404: "model not found (404)", 429: "limit reached or no credit (429)"}.get(r.status_code, f"error {r.status_code}")
                if r.status_code == 400 and "valid API key" in r.text:  # Gemini's way of saying 401
                    why = "the key was refused (400)"
                break
            d = r.json()
            _fails, last_error = 0, ""
            return d
        except (httpx.HTTPError, ValueError) as e:
            why = f"no answer ({type(e).__name__})"
    _failed(f"{body.get('model')}: {why}")
    return None


def _claude(p: Provider, m: str, system: str, user: str, schema: dict | None) -> tuple[str, int, int] | None:
    body = {"model": m, "max_tokens": 4000, "system": system, "messages": [{"role": "user", "content": user}]}
    out: dict = {"effort": p.effort} if m == p.model else {}
    if schema:
        out["format"] = {"type": "json_schema", "schema": schema}
    if out:
        body["output_config"] = out
    d = _post(f"{settings.llm_base_url or p.url}/messages", body, {"Authorization": f"Bearer {key()}", "anthropic-version": "2026-10-21"})
    if not d or d.get("stop_reason") != "end_turn":  # refused or cut off: use the fallback
        return None
    u = d.get("usage") or {}
    return "".join(b.get("text", "") for b in d["content"] if b.get("type") == "text"), u.get("input_tokens", 0), u.get("output_tokens", 0)


def _openai(p: Provider, m: str, system: str, user: str, schema: dict | None) -> tuple[str, int, int] | None:
    """OpenAI, Gemini and every service with the same format"""
    body = {"model": m, "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    if p.effort and m == p.model:
        body["reasoning_effort"] = p.effort
    if schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "result", "strict": True, "schema": schema}}
    d = _post(f"{settings.llm_base_url or p.url}/chat/completions", body, {"Authorization": f"Bearer {key()}"})
    if not d:
        return None
    u = d.get("usage") or {}
    return d["choices"][0]["message"]["content"] or "", u.get("prompt_tokens", 0), u.get("completion_tokens", 0)


def chat(system: str, user: str, schema: dict | None = None):
    """Text, or a dict when a JSON schema is given. None = use the fallback."""
    p = provider()
    if not p or not on():
        return None
    try:
        got = (_claude if p is PROVIDERS["claude"] else _openai)(p, model(), system, user, schema)
        if not got:
            return None
        text, tokens_in, tokens_out = got
        u = usage.get()
        if u is not None:
            u["in"] += tokens_in
            u["out"] += tokens_out
        return json.loads(text) if schema else text.strip() or None
    except (KeyError, IndexError, TypeError, ValueError) as e:
        log.warning("AI model: unreadable answer (%s)", type(e).__name__)
        return None


def embed_key() -> str:
    """Search by meaning uses OpenAI's vectors only, so vectors of two companies are never mixed. With another key the word search goes on alone,
    unless EMBED_API_KEY holds an OpenAI key."""
    if settings.embed_api_key:
        return settings.embed_api_key.strip()
    return key() if provider() is PROVIDERS["openai"] and not settings.llm_base_url else ""


def embed(texts: list[str]) -> list[list[float]] | None:
    if not embed_key() or time.monotonic() < _pause_until:
        return None
    d = _post(f"{settings.embed_base_url}/embeddings", {"model": settings.embed_model, "input": texts}, {"Authorization": f"Bearer {embed_key()}"})
    try:
        return [x["embedding"] for x in sorted(d["data"], key=lambda x: x["index"])] if d else None
    except (KeyError, TypeError):
        return None


if __name__ == "__main__":
    if not key():
        raise SystemExit("No key: put it in .env as LLM_API_KEY=")
    if not provider():
        raise SystemExit(problem())
    print(f"Key: {provider().name} · model: {model()} · search by meaning: {'on' if embed_key() else 'off (word search only)'}")
    schema = {"type": "object", "properties": {"guests": {"type": ["integer", "null"]}}, "required": ["guests"], "additionalProperties": False}
    a, b = chat("Reply in one short Hinglish sentence.", "Namaste!"), chat("Read the number of guests from the message.", "Hum pandrah log hain", schema)
    print(f"Answer: {a}\nUnderstood 'pandrah log': {b}")
    if embed_key():
        print("Vectors:", "ok" if embed(["pool"]) else "failed")
    raise SystemExit("OK" if a and b and not last_error else f"PROBLEM: {last_error or 'the answer could not be read'}")
