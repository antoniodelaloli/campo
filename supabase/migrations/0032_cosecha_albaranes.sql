-- =====================================================================
-- 0032 · Cosecha: albaranes de recolección (versión sencilla)
--
-- Cada albarán es un camión: número, fecha, kilos y comprador. Sus kilos se
-- pueden repartir entre parcelas y variedades (cosecha_albaranes_reparto).
-- Con albaranes, los KILOS de la campaña salen de ellos; la tabla «cosecha»
-- queda para la FACTURACIÓN (importe sin IVA, kilos liquidados, cobros).
--   · campana: de septiembre a agosto, sale de la fecha («2026/27»).
--   · Un mismo número no puede repetirse en la misma fecha (evita apuntar
--     dos veces el mismo albarán).
-- Nada se borra: lo que esté mal se marca como anulado.
-- =====================================================================

create table if not exists public.cosecha_albaranes (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  fecha date not null,
  campana text generated always as (
    ((case when extract(month from fecha) >= 9 then extract(year from fecha) else extract(year from fecha) - 1 end)::integer)::text
    || '/' ||
    lpad((((case when extract(month from fecha) >= 9 then extract(year from fecha) else extract(year from fecha) - 1 end)::integer + 1) % 100)::text, 2, '0')
  ) stored,
  kg numeric(14,2) not null,
  variedad text,
  comprador text,
  notas text,
  origen text not null default 'app',
  anulado boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cosecha_albaranes_numero_valido check (char_length(btrim(numero)) between 1 and 40),
  constraint cosecha_albaranes_kg_positivo check (kg > 0),
  constraint cosecha_albaranes_origen_valido check (origen in ('app', 'conector', 'import'))
);

comment on table public.cosecha_albaranes is
  'Albaranes de recolección (un camión cada uno): kilos por fecha y comprador; el reparto va en cosecha_albaranes_reparto.';

create unique index if not exists cosecha_albaranes_numero_fecha_uidx
  on public.cosecha_albaranes (lower(btrim(numero)), fecha) where not anulado;
create index if not exists cosecha_albaranes_campana_idx on public.cosecha_albaranes (campana) where not anulado;

create table if not exists public.cosecha_albaranes_reparto (
  id uuid primary key default gen_random_uuid(),
  albaran_id uuid not null references public.cosecha_albaranes(id),
  variedad text not null,
  finca_id uuid references public.fincas(id),
  zona_id uuid references public.zonas(id),
  parcela text,
  kg numeric(14,2) not null,
  anulado boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cosecha_reparto_kg_positivo check (kg >= 0),
  constraint cosecha_reparto_variedad_valida check (char_length(btrim(variedad)) between 2 and 60)
);

comment on table public.cosecha_albaranes_reparto is
  'Reparto de los kilos de un albarán por parcela y variedad (si no tiene, el albarán cuenta entero en su variedad).';

create index if not exists cosecha_reparto_albaran_idx on public.cosecha_albaranes_reparto (albaran_id) where not anulado;

-- RLS -------------------------------------------------------------------
alter table public.cosecha_albaranes enable row level security;
alter table public.cosecha_albaranes_reparto enable row level security;

drop policy if exists cosecha_albaranes_select on public.cosecha_albaranes;
create policy cosecha_albaranes_select on public.cosecha_albaranes
  for select to authenticated using ((select private.is_member()));
drop policy if exists cosecha_albaranes_insert on public.cosecha_albaranes;
create policy cosecha_albaranes_insert on public.cosecha_albaranes
  for insert to authenticated with check ((select private.is_writer()));
drop policy if exists cosecha_albaranes_update on public.cosecha_albaranes;
create policy cosecha_albaranes_update on public.cosecha_albaranes
  for update to authenticated using ((select private.is_writer())) with check ((select private.is_writer()));

drop policy if exists cosecha_reparto_select on public.cosecha_albaranes_reparto;
create policy cosecha_reparto_select on public.cosecha_albaranes_reparto
  for select to authenticated using ((select private.is_member()));
drop policy if exists cosecha_reparto_insert on public.cosecha_albaranes_reparto;
create policy cosecha_reparto_insert on public.cosecha_albaranes_reparto
  for insert to authenticated with check ((select private.is_writer()));
drop policy if exists cosecha_reparto_update on public.cosecha_albaranes_reparto;
create policy cosecha_reparto_update on public.cosecha_albaranes_reparto
  for update to authenticated using ((select private.is_writer())) with check ((select private.is_writer()));

-- Permisos explícitos (los proyectos nuevos de Supabase ya no los dan solos)
grant select, insert, update on public.cosecha_albaranes, public.cosecha_albaranes_reparto to authenticated;
grant all on public.cosecha_albaranes, public.cosecha_albaranes_reparto to service_role;
revoke delete, truncate on public.cosecha_albaranes, public.cosecha_albaranes_reparto from authenticated;
revoke all on public.cosecha_albaranes, public.cosecha_albaranes_reparto from anon;

drop trigger if exists trg_cosecha_albaranes_updated_at on public.cosecha_albaranes;
create trigger trg_cosecha_albaranes_updated_at before update on public.cosecha_albaranes
  for each row execute function private.set_updated_at();
drop trigger if exists trg_cosecha_albaranes_audit on public.cosecha_albaranes;
create trigger trg_cosecha_albaranes_audit after insert or update or delete on public.cosecha_albaranes
  for each row execute function private.audit_row();

drop trigger if exists trg_cosecha_reparto_updated_at on public.cosecha_albaranes_reparto;
create trigger trg_cosecha_reparto_updated_at before update on public.cosecha_albaranes_reparto
  for each row execute function private.set_updated_at();
drop trigger if exists trg_cosecha_reparto_audit on public.cosecha_albaranes_reparto;
create trigger trg_cosecha_reparto_audit after insert or update or delete on public.cosecha_albaranes_reparto
  for each row execute function private.audit_row();

-- Fin de la migración 0032
