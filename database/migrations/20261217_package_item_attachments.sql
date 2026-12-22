-- Ejecutar en Supabase SQL Editor para habilitar fotos asociadas a cada servicio.
-- Es seguro volver a ejecutarlo: tanto la tabla como la columna usan IF NOT EXISTS.
create table if not exists public.quote_attachments (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete restrict,
  object_path text not null unique,
  file_name text not null,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  created_by text not null,
  created_at timestamptz not null default now()
);

alter table public.quote_attachments
  add column if not exists item_key text;

alter table public.quote_attachments enable row level security;
revoke all on public.quote_attachments from anon, authenticated;
grant all on public.quote_attachments to service_role;

create index if not exists quote_attachments_quote_item_idx
  on public.quote_attachments (quote_id, item_key, created_at);
