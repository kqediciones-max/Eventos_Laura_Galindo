-- Ejecutar una vez en Supabase SQL Editor para asociar fotos a cada servicio.
alter table public.quote_attachments
  add column if not exists item_key text;

create index if not exists quote_attachments_quote_item_idx
  on public.quote_attachments (quote_id, item_key, created_at);
