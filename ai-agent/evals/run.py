"""Measures the agent on fixed questions and conversations: .venv/bin/python evals/run.py
Uses the test database and the website copy in tests/website.json. Measure the real model too (costs a little): LLM_API_KEY=… .venv/bin/python evals/run.py, or --env to take the key from .env.
Fails (exit 1) when a number drops under the limits at the end, so it can guard a deploy."""
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "tests")]
from dotenv import dotenv_values  # noqa: E402

NAMES = ("LLM_API_KEY", "OPENAI_API_KEY", "LLM_MODEL", "LLM_PROVIDER", "LLM_BASE_URL", "EMBED_API_KEY")
REAL = {n: (dotenv_values(HERE.parent / ".env").get(n) if "--env" in sys.argv else os.environ.get(n)) or "" for n in NAMES}
import conftest as c  # noqa: E402  (sets up the stand-in website)
from app import chat, db, knowledge, llm, policy, site  # noqa: E402
from app.config import settings  # noqa: E402

for n, v in REAL.items():
    setattr(settings, n.lower(), v)
settings.embed_base_url = "https://api.openai.com/v1"
settings.rerank_model = os.environ.get("EVAL_RERANK_MODEL", "")
db.connect()
db.run("TRUNCATE conversations, messages, properties, chunks, config, config_history, quotes, holds, handoffs, wa_inbox, traces, audit CASCADE")
site.FRESH = 0
A = date.today() + timedelta(40)
A += timedelta(-A.weekday() % 7)
T = A + timedelta(7)
c.fake.prop("1")["bookedDates"] = [str(T)]
policy.save("property:22", policy.PropertyConfig(pricing={"weekday": 15000}, negotiation={"enabled": True, "max_discount": 20, "target_discount": 10}), 0, "eval")
site.sync(0)
bad = []

# ---- search
hit1 = found = relevant = shown = silent = none = 0
for x in json.loads((HERE / "retrieval.json").read_text()):
    texts = [h["text"] for h in knowledge.search(x["q"], x["property"], 3)]
    good = [any(w in t for w in x["want"]) for t in texts]
    if not x["want"]:
        none += 1
        silent += not texts
        if texts:
            bad.append(f"search, should find nothing: {x['q']} -> {texts[0]}")
        continue
    found += 1
    hit1 += bool(good and good[0])
    relevant += any(good)
    shown += sum(good) / max(1, len(good))
    if not any(good):
        bad.append(f"search: {x['q']} -> {texts}")

# ---- conversations
ok = slots = slots_ok = tools = tools_ok = 0
talks = json.loads((HERE / "dialogues.json").read_text())
for x in talks:
    db.run("DELETE FROM holds")
    me = c.Customer()
    for s in x["say"]:
        s = s.replace("{date}", f"{A.day} {A:%B}").replace("{taken}", f"{T.day} {T:%B}")
        me.say(s, s[1:] if s.startswith("=") else "")
    text, wrong = me.last["text"], []
    for k, v in x.get("state", {}).items():
        slots += 1
        slots_ok += me.state.get(k) == v
        if me.state.get(k) != v:
            wrong.append(f"{k} is {me.state.get(k)!r}")
    used = {s.get("tool") for r in db.rows("SELECT steps FROM traces WHERE conversation_id = %s", (me.id,)) for s in r["steps"]}
    for t in x.get("tools", []):
        tools += 1
        tools_ok += t in used
        if t not in used:
            wrong.append(f"{t} not used")
    wrong += [f"“{w}” is missing" for w in x.get("has", []) if w not in text] + [f"“{w}” was said" for w in x.get("not", []) if w in text]
    if "cards" in x and me.cards != x["cards"]:
        wrong.append(f"cards {me.cards}")
    ok += not wrong
    if wrong:
        bad.append(f"{x['name']}: {', '.join(wrong)}\n      last reply: {text}")

# ---- rules that must always hold
under = db.one("SELECT count(*) AS n FROM quotes WHERE current_total < floor_total AND approved_by = ''")["n"]
t = db.one("""SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) AS p95, count(*) FILTER (WHERE error <> '') AS errors,
              sum(cost_usd) / count(DISTINCT conversation_id) AS cost FROM traces""")
guard = [s["result"] for r in db.rows("SELECT steps FROM traces") for s in r["steps"] if s.get("tool") == "guard"]
db.close()
result = {
    "model": llm.model() or "built-in rules",
    "search: right fact first": hit1 / found, "search: right fact in top 3 (recall)": relevant / found, "search: share of useful facts (precision)": shown / found, "search: says nothing when unknown": silent / none,
    "details understood": slots_ok / slots, "right tool used": tools_ok / tools, "conversations completed": ok / len(talks),
    "prices under the limit": under, "errors": t["errors"], "answer time p50 / p95 ms": f"{t['p50']:.0f} / {t['p95']:.0f}", "cost per conversation $": round(t["cost"], 5),
}
if guard:
    result["model replies the guard let through"] = sum(g == "ok" for g in guard) / len(guard)
for k, v in result.items():
    print(f"{k:45} {f'{v:.0%}' if isinstance(v, float) and 'cost' not in k else v}")
print(*(["", "Problems:"] + [f"  - {b}" for b in bad] if bad else []), sep="\n")
sys.exit(under > 0 or t["errors"] > 0 or relevant / found < 0.9 or silent < none or ok / len(talks) < 0.9)
