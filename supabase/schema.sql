-- Rode no SQL Editor do Supabase.
create extension if not exists "pgcrypto";

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  name text,
  status text not null default 'ai' check (status in ('ai','human','optout')),
  stage text not null default 'novo',
  interest text,
  notes text,
  bot_enabled boolean not null default false,
  last_message_at timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','human')),
  content text not null,
  zapi_message_id text unique,
  created_at timestamptz default now()
);

create index if not exists messages_conv_created_idx
  on messages (conversation_id, created_at desc);

-- Acesso só pelo backend (service role). Mantém RLS ligado e sem policies.
alter table conversations enable row level security;
alter table messages enable row level security;

-- Projetos novos do Supabase não dão permissão automática ao service_role.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.conversations, public.messages to service_role;

-- Se a tabela já existia:
-- alter table conversations add column if not exists bot_enabled boolean not null default false;
