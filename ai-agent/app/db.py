"""The agent's own PostgreSQL database. The website's database is never opened from here."""
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('web', 'whatsapp')),
  external_id text NOT NULL,               -- web: hash of the visitor's secret token; whatsapp: phone number
  status text NOT NULL DEFAULT 'bot' CHECK (status IN ('bot', 'human')),
  state jsonb NOT NULL DEFAULT '{}',
  approved_fields jsonb NOT NULL DEFAULT '[]',
  needs_attention text NOT NULL DEFAULT '',
  last_user_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'agent')),
  text text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  external_id text,
  delivery text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conv_idx ON messages (conversation_id, id);
CREATE INDEX IF NOT EXISTS messages_ext_idx ON messages (external_id) WHERE external_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS properties (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  hash text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  live boolean NOT NULL DEFAULT true,
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chunks (
  id bigserial PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties ON DELETE CASCADE,
  property_name text NOT NULL,
  category text NOT NULL,
  source text NOT NULL,
  text text NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('public', 'restricted')),
  version integer NOT NULL,
  embedding real[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chunks_prop_idx ON chunks (property_id);
CREATE TABLE IF NOT EXISTS config (           -- key: 'global' or 'property:<id>'
  key text PRIMARY KEY, value jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
  updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS config_history (
  key text NOT NULL, version integer NOT NULL, value jsonb NOT NULL, updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (key, version)
);
CREATE TABLE IF NOT EXISTS quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  property_id text NOT NULL, room text NOT NULL DEFAULT '', rooms integer NOT NULL DEFAULT 1,
  check_in date NOT NULL, check_out date NOT NULL, guests integer NOT NULL,
  list_total integer NOT NULL, current_total integer NOT NULL,
  floor_total integer NOT NULL,                -- internal: never leaves the backend except to the admin page
  negotiable boolean NOT NULL, rounds integer NOT NULL DEFAULT 0, approved_by text NOT NULL DEFAULT '',
  breakdown jsonb NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'requested', 'replaced')),
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quotes_conv_idx ON quotes (conversation_id, created_at DESC);
CREATE TABLE IF NOT EXISTS holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL UNIQUE REFERENCES quotes ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  property_id text NOT NULL, room text NOT NULL, rooms integer NOT NULL,
  check_in date NOT NULL, check_out date NOT NULL,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS holds_prop_idx ON holds (property_id, expires_at);
CREATE TABLE IF NOT EXISTS handoffs (         -- waiting to go to the website's Enquiries inbox
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  kind text NOT NULL, body jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0, error text NOT NULL DEFAULT '',
  next_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wa_inbox (         -- one row per WhatsApp message id: a repeated webhook does nothing
  id text PRIMARY KEY, phone text NOT NULL, text text NOT NULL, button text NOT NULL DEFAULT '',
  done boolean NOT NULL DEFAULT false, attempts integer NOT NULL DEFAULT 0, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS traces (
  id bigserial PRIMARY KEY,
  conversation_id uuid REFERENCES conversations ON DELETE CASCADE,
  channel text NOT NULL, user_text text NOT NULL, reply text NOT NULL DEFAULT '',
  intent text NOT NULL DEFAULT '', steps jsonb NOT NULL DEFAULT '[]', chunks jsonb NOT NULL DEFAULT '[]',
  model text NOT NULL DEFAULT '', tokens_in integer NOT NULL DEFAULT 0, tokens_out integer NOT NULL DEFAULT 0,
  cost_usd double precision NOT NULL DEFAULT 0, ms integer NOT NULL DEFAULT 0, error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS traces_created_idx ON traces (created_at DESC);
CREATE TABLE IF NOT EXISTS audit (
  id bigserial PRIMARY KEY, who text NOT NULL, action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);
"""

pool: ConnectionPool | None = None


def connect() -> None:
    global pool
    if pool:
        return
    pool = ConnectionPool(settings.database_url, min_size=1, max_size=10, open=True, kwargs={"row_factory": dict_row})
    with pool.connection() as c:
        # The website's own database has a "users" table. Refuse it, so the two are never mixed.
        if c.execute("SELECT to_regclass('public.users') AS t").fetchone()["t"]:
            raise RuntimeError("DATABASE_URL points at the website's database. Give the agent its own: createdb basera_ai")
        c.execute(SCHEMA)


def close() -> None:
    global pool
    if pool:
        pool.close()
        pool = None


@contextmanager
def tx():
    """One transaction: everything in it is saved together, or nothing is."""
    with pool.connection() as c:
        yield c


def rows(sql, params=()):
    with pool.connection() as c:
        return c.execute(sql, params).fetchall()


def one(sql, params=()):
    with pool.connection() as c:
        return c.execute(sql, params).fetchone()


def run(sql, params=()) -> int:
    with pool.connection() as c:
        return c.execute(sql, params).rowcount


def audit(who: str, action: str, **detail) -> None:
    run("INSERT INTO audit (who, action, detail) VALUES (%s, %s, %s)", (who, action, Jsonb(detail)))
