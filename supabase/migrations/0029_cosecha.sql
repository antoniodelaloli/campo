-- =====================================================================
-- 0029 · Cosecha: producción y facturación por campaña
--
-- Cada fila es lo vendido de una variedad en una campaña, a uno de dos niveles:
--   · nivel 'variedad': el total de la variedad en la campaña (kg, importe,
--     €/kg, comprador). Es lo que suma en los totales.
--   · nivel 'parcela': el desglose por parcela o recinto, cuando se conoce
--     (kg y, si lo hay, importe). Sirve para kg/ha y kg/árbol; no se suma
--     encima del total de la variedad.
-- Importes sin IVA. Nada se borra: lo que esté mal se marca como anulado.
-- Lo usa la versión sencilla (pantalla Cosecha y conector). Campo de momento
-- sigue con sus cifras de documentos.
-- =====================================================================

create table if not exists public.cosecha (
  id uuid primary key default gen_random_uuid(),
  campana text not null,
  nivel text not null default 'variedad',
  variedad text not null,
  finca_id uuid references public.fincas(id),
  zona_id uuid references public.zonas(id),
  parcela text,
  superficie_ha numeric(10,4),
  n_arboles integer,
  kg numeric(14,2) not null,
  importe_eur numeric(14,2),
  precio_eur_kg numeric(10,6),
  comprador text,
  fecha_desde date,
  fecha_hasta date,
  cobrado_eur numeric(14,2),
  notas text,
  origen text not null default 'app',
  anulado boolean not null default false,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cosecha_campana_formato check (campana ~ '^\d{4}/\d{2}$'),
  constraint cosecha_nivel_valido check (nivel in ('variedad', 'parcela')),
  constraint cosecha_origen_valido check (origen in ('app', 'conector', 'import')),
  constraint cosecha_kg_positivo check (kg >= 0),
  constraint cosecha_importe_positivo check (importe_eur is null or importe_eur >= 0),
  constraint cosecha_cobrado_valido check (cobrado_eur is null or cobrado_eur >= 0),
  constraint cosecha_fechas check (fecha_hasta is null or fecha_desde is null or fecha_hasta >= fecha_desde),
  constraint cosecha_parcela_con_sitio check (nivel = 'variedad' or finca_id is not null or zona_id is not null or parcela is not null)
);

comment on table public.cosecha is
  'Producción y facturación (sin IVA) por campaña y variedad; nivel parcela = desglose, no suma en los totales.';

create index if not exists cosecha_campana_idx on public.cosecha (campana) where not anulado;
create index if not exists cosecha_finca_idx on public.cosecha (finca_id);

alter table public.cosecha enable row level security;

drop policy if exists cosecha_select on public.cosecha;
create policy cosecha_select on public.cosecha
  for select to authenticated using ((select private.is_member()));

drop policy if exists cosecha_insert on public.cosecha;
create policy cosecha_insert on public.cosecha
  for insert to authenticated with check ((select private.is_writer()));

drop policy if exists cosecha_update on public.cosecha;
create policy cosecha_update on public.cosecha
  for update to authenticated using ((select private.is_writer())) with check ((select private.is_writer()));

-- Permisos explícitos (los proyectos nuevos de Supabase ya no los dan solos)
grant select, insert, update on public.cosecha to authenticated;
grant all on public.cosecha to service_role;
revoke delete, truncate on public.cosecha from authenticated;
revoke all on public.cosecha from anon;

drop trigger if exists trg_cosecha_updated_at on public.cosecha;
create trigger trg_cosecha_updated_at before update on public.cosecha
  for each row execute function private.set_updated_at();

drop trigger if exists trg_cosecha_audit on public.cosecha;
create trigger trg_cosecha_audit after insert or update or delete on public.cosecha
  for each row execute function private.audit_row();
