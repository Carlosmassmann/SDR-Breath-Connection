-- Painel da equipe: rode no SQL Editor do Supabase (depois do schema.sql).
-- Pode rodar mais de uma vez sem problema.

-- 1) LEADS: campos extras na tabela de conversas
alter table conversations add column if not exists email text;
alter table conversations add column if not exists city text;
alter table conversations add column if not exists interested_in text;   -- evento/formação de interesse
alter table conversations add column if not exists updated_at timestamptz default now();
alter table conversations add column if not exists source text;            -- origem (ex.: trafego_retiro)

-- 2) EVENTOS E FORMAÇÕES
create table if not exists offerings (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'evento' check (kind in ('evento','formacao','curso','retiro')),
  title text not null,
  status text not null default 'rascunho'
    check (status in ('rascunho','em_breve','aberto','esgotado','encerrado')),
  modality text not null default 'presencial' check (modality in ('presencial','online','hibrido')),
  start_date date,
  end_date date,
  schedule text,          -- horários / programação resumida
  location text,          -- local (ex.: Mevlana Garden)
  city text,              -- cidade/UF
  price numeric(10,2),    -- valor à vista
  price_notes text,       -- parcelamento, lote, o que está incluso no valor
  total_spots integer,
  spots_left integer,
  purchase_url text,
  description text,       -- o que é, para quem é, o que inclui
  ai_notes text,          -- instruções específicas para a IA sobre esta oferta
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- Boas-vindas automáticas para leads do anúncio (texto + PDF)
alter table offerings add column if not exists welcome_message text;
alter table offerings add column if not exists welcome_pdf_url text;
alter table offerings add column if not exists welcome_pdf_name text;

create index if not exists offerings_status_idx on offerings (status, start_date);

-- 3) ACERVO (o que a IA estuda)
create table if not exists knowledge_docs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'outro'
    check (category in ('tom_de_voz','marca','produto','evento','formacao','transcricao','objecoes','faq','regras','outro')),
  offering_id uuid references offerings(id) on delete set null,
  content text not null default '',
  active boolean not null default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists knowledge_docs_cat_idx on knowledge_docs (category, active);

-- Acesso só pelo backend (service role). RLS ligado e sem policies.
alter table offerings enable row level security;
alter table knowledge_docs enable row level security;

grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.conversations, public.messages, public.offerings, public.knowledge_docs
  to service_role;


-- Pausa geral da Sara (disjuntor de envios automáticos)
create table if not exists app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);
alter table app_settings enable row level security;
grant all on table app_settings to service_role;

-- Chamados para o Juliano (dúvidas da Sara e atendimento humano detectado)
create table if not exists tickets (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references conversations(id) on delete cascade,
  kind text not null check (kind in ('duvida','humano')),
  status text not null default 'aberto' check (status in ('aberto','aguardando_aprovacao','fechado')),
  question text,
  answer text,
  draft text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists tickets_open_idx on tickets (status) where status <> 'fechado';
alter table tickets enable row level security;
grant all on table tickets to service_role;
grant usage, select on all sequences in schema public to service_role;
