"""Talk to the agent in the terminal: .venv/bin/python talk.py ["message" "message" ...]   (a tapped button: "=book")"""
import sys

from app import chat, db, site

db.connect()
site.sync()
token, conv = chat.new_web_session()


def say(m: str) -> None:
    r = chat.handle(conv["id"], m, m[1:] if m.startswith("=") else "")
    print(f"\n> {m}\n{r['text'] if r else '(a person has taken over)'}")
    p = r["payload"] if r else {}
    for c in p.get("cards", []):
        print(f"   [{c['name']} | {c['location']} | max {c['guests']} | {', '.join(c['why'])} | available: {c['available']}]")
    if p.get("quick"):
        print("   buttons:", " / ".join(f"{q['label']} ={q['payload']}" for q in p["quick"]))


for m in sys.argv[1:] or iter(lambda: input("\n> "), ""):
    say(m)
db.close()
