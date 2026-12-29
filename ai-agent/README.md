# Basera AI agent

Sales agent for the website chat and WhatsApp. It lives in this folder and has its own database. The website only has the chat button and one forwarding rule (`AI_URL`).

```
Website Admin → website API (GET /api/content, public data only)
                     │ read live, at most 15 s old; knowledge refreshed every 30 s
                     ▼
   understand → discovery | knowledge | stay (availability + price) | negotiation | booking | human → respond → guard
                     ▲                                                             │
   website widget ───┴─── WhatsApp Cloud API          POST /api/v1/enquiries ◄─────┘ (Admin → Enquiries)
```

## Start on this Mac

```bash
cd ai-agent
uv venv --python 3.14 .venv && uv pip install --python .venv/bin/python -r requirements.txt   # once
createdb basera_ai && cp .env.example .env                                                    # once
.venv/bin/uvicorn app.main:app --port 8100        # the website's API must run on port 5050
```

- Chat: http://localhost:8100/demo · Admin: http://localhost:8100/admin (your normal Basera admin login)
- In the terminal: `.venv/bin/python talk.py`
- For local use set `COOKIE_SECURE=false` and `SITE_URL=http://localhost:3000` in `.env`
- A request made in the chat becomes a real enquiry in the website it is connected to (with the owner's WhatsApp alert).

## Before customers use it

1. **Prices**: Admin → Bot → a property → Price. The website only has "Starting from…", so until a price is entered the agent asks for name and number and passes the customer to the team. Hotel rooms use the room prices of the website.
2. **Bargaining** is off until you switch it on and set the most discount.
3. **Teach the bot** (Admin → Bot): DJ, alcohol, bonfire charge and everything else that is not on the website, for one or several properties. If the website says something else, tick "Stop using" for that line. Questions the bot could not answer are listed at the top.
4. `LLM_API_KEY` in `.env` for freer language. Without it the built-in rules answer.

## Changing the AI model

Only the key changes, never the code. Put it in `.env` as `LLM_API_KEY=…`, run `.venv/bin/python -m app.llm` to check it, restart the agent.

| Key begins with | Used | Search by meaning |
|---|---|---|
| `sk-…` | OpenAI `gpt-6-luna` | on |
| `sk-ant-…` | Claude `claude-haiku-5-5` | word search only, or `EMBED_API_KEY` with an OpenAI key |
| `AIza…`, `AQ.…` | Gemini `gemini-3.5-flash-lite` | the same |

- Another model of the same company: `LLM_MODEL=…`. If it does not belong to the key's company it is ignored, so a forgotten line cannot stop the bot.
- Key not recognised: `LLM_PROVIDER=openai`, `claude` or `gemini`.
- Another service with OpenAI's format: `LLM_BASE_URL` and `LLM_MODEL`.
- When the model fails (wrong key, no credit), the built-in rules answer and Admin → Bot shows why.

## Who decides what

| Question | Decided by |
|---|---|
| Is it free? | `availability.py`: the website's booked dates + open chat requests |
| What does it cost? | `pricing.py`: your prices. Property rule → rule for all → weekend / weekday |
| How low? | `negotiation.py`: your limits, in rounds. Lower only with an admin's approval in Chats |
| What may be told? | `policy.py`: internal and hidden fields never enter the knowledge base |
| How is it worded? | The model, for answers and bargaining. `guard.py` drops a reply with a number, link or promise that is not in the facts |

The model has no tools and never sees a limit. Order when settings disagree: backend rules → visibility → property instructions → general instructions.

**A chat request is not a booking.** It checks dates and price again, keeps other *chat* customers off those dates for `HOLD_MINUTES`, and lands in Enquiries. The website's calendar stays open until you enter the booking there.

## How a reply is made

1. `nlu.py` reads the message, `agent.py` decides everything in code: property, dates, price, booking.
2. `talk.py` lets the model write the reply from the conversation, the public facts and that decision (RESULT).
3. `guard.py` checks it. A price, discount, date, facility or booking nobody wrote about is refused; after a second refusal the built-in reply is used.

While it works, `/chat/messages` streams `step` events (what it is doing now), then the checked `message`. 👍/👎 under a reply goes to `POST /chat/feedback` and shows up in the admin chat view.
Cost with `gemini-3.5-flash-lite`: about $0.001 to $0.002 a message. A free key answers only a few messages a minute; above that the built-in replies take over.

## Put it on the live server

1. Copy the folder (without `.venv` and `.env`), create the venv, a database `basera_ai` and `.env` there (`SITE_API_URL` = the API's local address, `COOKIE_SECURE=true`).
2. `pm2 start ".venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8100" --name basera-ai`. One process only: messages of one chat are kept in order inside it.
3. nginx, inside the `baserastay.in` server block:
   ```nginx
   location /ai/ {
       proxy_pass http://127.0.0.1:8100/;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_buffering off;
   }
   ```
4. The website already has the button (`app/layout.tsx`, `next.config.js`): it shows when `AI_URL=http://127.0.0.1:8100` stands in `.env.local` **while building**. With it the website itself forwards `/ai/…`, so step 3 is optional.
5. Add `basera_ai` to the nightly backup.

Switch off at any time: Admin → Settings → "Chat on the website is on".

### WhatsApp
Create an app with WhatsApp at developers.facebook.com, fill in the `WA_…` lines of `.env`, restart, then set the webhook to `https://baserastay.in/ai/whatsapp/webhook` with your verify token and subscribe to `messages`. A number connected to the Cloud API may stop working in the normal WhatsApp app: check Meta's current rules before using your main number.

## API

| | |
|---|---|
| `POST /chat/session` | → `{token}`; sent as `X-Chat-Token` from then on |
| `POST /chat/messages` `{text, payload?}` | event stream: `typing`, then `message` `{id, text, payload: {cards, images, quick, ask}}` |
| `GET /chat/messages?after=id` · `DELETE /chat/session` | history · delete everything of this visitor |
| `GET/POST /whatsapp/webhook` | Meta; signature checked, repeated messages ignored |
| `POST /internal/sync` (`X-Sync-Secret`) | read the website now |
| `GET /health` | for monitoring |
| `/admin/api/*` | admin page; a viewer can only read |

## Tests

```bash
createdb basera_ai_test                 # once; tests empty it
.venv/bin/python -m pytest -q           # 92 tests
.venv/bin/python evals/run.py           # search quality, understanding, tools, limits, speed
```
Add a line to `evals/*.json` whenever the agent answers something badly.

## Different from the original brief, and why

- **No pgvector**: about 160 facts are searched in memory, exactly, in under a millisecond. Vectors are in a normal column.
- **No Langfuse**: every step, fact, token, cost and error is in the `traces` table and under Chats → "Details for a developer". No customer chat goes to another company for this.
- **Polling, not webhooks** from the website: a webhook would need changes in the website's code. `/internal/sync` is ready for one.
- **The reply arrives whole**, after "typing": it has to be checked before anyone sees it.
- **Bookings are requests**: your process confirms after the token payment, and the website's booking form needs ID and other details a chat should not collect.
- **AI settings are on their own admin page**, to keep the code apart.
- Reranker: optional (`RERANK_MODEL`), off by default because of its memory use.
