-- =====================================================================
-- 0033 · Parcelas agrícolas (versión sencilla)
--
-- La unidad de producción es la PARCELA agrícola, no el sector de riego:
-- una parcela puede regarse con dos sectores (p. ej. «alta» y «baja») y un
-- sector puede regar varias parcelas. Cada parcela lleva su superficie, sus
-- árboles y su variedad, y si está en producción (los plantones no cuentan
-- para el rendimiento). Con ellas se calculan kg/ha y kg/árbol por parcela,
-- variedad y campaña.
--   · zonas.parcela_id: a qué parcela pertenece cada zona o sector.
--   · El reparto de los albaranes y el desglose de la facturación apuntan a
--     su parcela (parcela_id).
-- Nada se borra: una parcela que ya no existe se marca como inactiva.
-- =====================================================================

create table if not exists public.parcelas (
  id uuid primary key default gen_random_uuid(),
  finca_id uuid not null references public.fincas(id),
  nombre text not null,
  alias text[] not null default '{}',
  variedad text,
  superficie_ha numeric(10,4),
  n_arboles integer,
  en_produccion boolean not null default true,
  recinto_sigpac text,
  notas text,
  activa boolean not null default true,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint parcelas_nombre_valido check (char_length(btrim(nombre)) between 1 and 80),
  constraint parcelas_superficie_valida check (superficie_ha is null or superficie_ha > 0),
  constraint parcelas_arboles_validos check (n_arboles is null or n_arboles >= 0),
  constraint parcelas_finca_nombre_unico unique (finca_id, nombre)
);

comment on table public.parcelas is
  'Parcelas agrícolas: unidad de producción (superficie, árboles, variedad, en producción o plantones), aparte de los sectores de riego.';

alter table public.zonas add column if not exists parcela_id uuid references public.parcelas(id);
alter table public.cosecha add column if not exists parcela_id uuid references public.parcelas(id);
alter table public.cosecha_albaranes_reparto add column if not exists parcela_id uuid references public.parcelas(id);

create index if not exists zonas_parcela_idx on public.zonas (parcela_id);
create index if not exists cosecha_parcela_idx on public.cosecha (parcela_id);
create index if not exists cosecha_reparto_parcela_idx on public.cosecha_albaranes_reparto (parcela_id);

-- El desglose de la facturación puede decir solo la parcela
alter table public.cosecha drop constraint if exists cosecha_parcela_con_sitio;
alter table public.cosecha add constraint cosecha_parcela_con_sitio
  check (nivel = 'variedad' or finca_id is not null or zona_id is not null or parcela_id is not null or parcela is not null);

-- RLS -------------------------------------------------------------------
alter table public.parcelas enable row level security;

drop policy if exists parcelas_select on public.parcelas;
create policy parcelas_select on public.parcelas
  for select to authenticated using ((select private.is_member()));
drop policy if exists parcelas_insert on public.parcelas;
create policy parcelas_insert on public.parcelas
  for insert to authenticated with check ((select private.is_writer()));
drop policy if exists parcelas_update on public.parcelas;
create policy parcelas_update on public.parcelas
  for update to authenticated using ((select private.is_writer())) with check ((select private.is_writer()));

grant select, insert, update on public.parcelas to authenticated;
grant all on public.parcelas to service_role;
revoke delete, truncate on public.parcelas from authenticated;
revoke all on public.parcelas from anon;

drop trigger if exists trg_parcelas_updated_at on public.parcelas;
create trigger trg_parcelas_updated_at before update on public.parcelas
  for each row execute function private.set_updated_at();
drop trigger if exists trg_parcelas_audit on public.parcelas;
create trigger trg_parcelas_audit after insert or update or delete on public.parcelas
  for each row execute function private.audit_row();

-- Fin de la migración 0033
