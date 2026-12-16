-- Permite editar documentos de venta activos y registra quién/cuándo los editó.
-- Los documentos anulados y las eliminaciones siguen protegidos.
alter table public.sales_documents
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by text not null default '';

create or replace function public.protect_sales_document() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'Los documentos de venta no se eliminan.'; end if;
  if old.status = 'annulled' then raise exception 'El documento anulado es inmutable.'; end if;
  if new.id <> old.id or new.quote_id <> old.quote_id or new.sale_number <> old.sale_number
     or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'No se pueden cambiar los identificadores ni el origen del documento.';
  end if;
  if new.status = 'annulled' then
    if (to_jsonb(new) - array['status','annulled_at','annulled_by','annulment_reason','updated_at','updated_by'])
       <> (to_jsonb(old) - array['status','annulled_at','annulled_by','annulment_reason','updated_at','updated_by'])
       or new.annulled_at is null or new.annulled_by is null or length(trim(new.annulment_reason)) = 0 then
      raise exception 'Solo se permite anular un documento sin cambiar sus datos y con motivo.';
    end if;
  elsif new.status <> 'active' or new.annulled_at is distinct from old.annulled_at
     or new.annulled_by is distinct from old.annulled_by
     or new.annulment_reason is distinct from old.annulment_reason then
    raise exception 'El documento solo puede editarse mientras esté activo.';
  end if;
  return new;
end;
$$;
