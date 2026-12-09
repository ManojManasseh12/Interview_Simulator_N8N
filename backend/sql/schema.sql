-- Adaptive Interview Simulator — Supabase / Postgres schema
-- Run once in Supabase Dashboard → SQL Editor.
--
-- The FastAPI backend also creates these tables automatically at startup
-- (SQLAlchemy ``metadata.create_all``). Running this file makes the schema
-- explicit and lets you inspect the tables in the Supabase Table Editor.
--
-- Column types mirror ``backend/app/db/repository.py``. JSON documents use
-- JSONB on Postgres (SQLite keeps plain JSON in local development).

create table if not exists sessions (
  session_id varchar(64) primary key,
  job_title varchar(255) not null,
  seniority varchar(16) not null,
  status varchar(16) not null,
  state jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create index if not exists sessions_updated_at_idx
  on sessions (updated_at desc);

create table if not exists turns (
  id serial primary key,
  session_id varchar(64) not null,
  turn_number integer not null,
  competency varchar(255) not null,
  question text not null,
  answer text not null,
  score integer not null,
  decision varchar(32) not null,
  off_topic boolean not null default false,
  why_note text not null,
  strengths text not null default '',
  gaps text not null default '',
  created_at timestamptz not null,
  constraint uq_turns_session_turn unique (session_id, turn_number)
);

create index if not exists turns_session_id_idx
  on turns (session_id);

create table if not exists reports (
  session_id varchar(64) primary key,
  report jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- Optional hardening: the backend connects directly as the postgres role,
-- which bypasses RLS. Enabling RLS with no policies blocks the public
-- anon/authenticated Supabase client from reading interview data.
alter table sessions enable row level security;
alter table turns enable row level security;
alter table reports enable row level security;

-- Mirrored Supabase Auth users (see backend/app/db/profiles.py). The backend
-- writes these rows after verifying a token; the public client cannot read
-- other users' profiles because RLS has no policies.
create table if not exists profiles (
  user_id varchar(128) primary key,
  email varchar(320),
  provider varchar(32),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

alter table profiles enable row level security;

-- LangGraph creates its own checkpoint tables via
-- ``PostgresSaver.setup()`` (checkpoints, checkpoint_blobs, checkpoint_writes,
-- checkpoint_migrations). Supabase grants the public anon/authenticated roles
-- access to public tables by default, and those tables hold the full interview
-- state, so lock them down as well. They may not exist yet when this file runs,
-- hence the existence check. The backend's postgres role bypasses RLS.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'checkpoints', 'checkpoint_blobs', 'checkpoint_writes', 'checkpoint_migrations'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format(
        'alter table public.%I enable row level security', table_name
      );
    end if;
  end loop;
end $$;
