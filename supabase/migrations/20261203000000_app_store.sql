-- Storage for the driving-test app. Each row keeps one app object as JSON
-- (the shape the server already works with); the server reads/writes these
-- tables directly over DATABASE_URL, never through the public Data API.

create table if not exists public.students (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id text primary key, -- session token
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teacher_sessions (
  id text primary key, -- session token
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists students_created_at_idx on public.students (created_at, id);
create index if not exists sessions_created_at_idx on public.sessions (created_at, id);
create index if not exists teacher_sessions_created_at_idx on public.teacher_sessions (created_at, id);

-- Lock the tables away from the anon/authenticated API keys: RLS on with no
-- policies, and no grants. Only the server's database role can touch them.
alter table public.students enable row level security;
alter table public.sessions enable row level security;
alter table public.teacher_sessions enable row level security;
revoke all on public.students, public.sessions, public.teacher_sessions from anon, authenticated;
