-- =====================================================================
-- 0028 · Recintos SIGPAC y plano de las fincas
--
-- Cada finca guarda los contornos oficiales de sus recintos SIGPAC
-- (provincia-municipio-polígono-parcela-recinto). La app los dibuja en el
-- estilo pixel de Campo y pone en cada recinto las zonas que lo ocupan
-- (zonas.recinto_sigpac contiene su código).
--
-- Los contornos se descargan del servicio público de SIGPAC:
--   sigpac-hubcloud.es/servicioconsultassigpac/query/recinfo/{prov}/{mun}/0/0/{pol}/{par}/{rec}.geojson
--
-- Solo esquema: los recintos de cada finca van en su propio archivo de datos.
-- =====================================================================

create table if not exists public.recintos_sigpac (
  id uuid primary key default gen_random_uuid(),
  finca_id uuid not null references public.fincas(id) on delete cascade,
  codigo text not null,
  superficie_ha numeric(10,4),
  uso_sigpac text,
  geom extensions.geometry(MultiPolygon, 4326) not null,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recintos_sigpac_codigo_formato check (codigo ~ '^\d{1,2}-\d{1,3}-\d{1,3}-\d{1,5}-\d{1,5}$'),
  unique (finca_id, codigo)
);

comment on table public.recintos_sigpac is
  'Recintos SIGPAC de cada finca (contorno oficial). Código provincia-municipio-polígono-parcela-recinto, p. ej. 41-101-6-102-2.';

create index if not exists recintos_sigpac_finca_idx on public.recintos_sigpac (finca_id);
create index if not exists recintos_sigpac_geom_idx on public.recintos_sigpac using gist (geom);

alter table public.recintos_sigpac enable row level security;

drop policy if exists recintos_sigpac_select on public.recintos_sigpac;
create policy recintos_sigpac_select on public.recintos_sigpac
  for select to authenticated using ((select private.is_member()));

drop policy if exists recintos_sigpac_insert on public.recintos_sigpac;
create policy recintos_sigpac_insert on public.recintos_sigpac
  for insert to authenticated with check ((select private.is_admin()));

drop policy if exists recintos_sigpac_update on public.recintos_sigpac;
create policy recintos_sigpac_update on public.recintos_sigpac
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

revoke delete, truncate on public.recintos_sigpac from authenticated;

drop trigger if exists trg_recintos_sigpac_updated_at on public.recintos_sigpac;
create trigger trg_recintos_sigpac_updated_at before update on public.recintos_sigpac
  for each row execute function private.set_updated_at();

drop trigger if exists trg_recintos_sigpac_audit on public.recintos_sigpac;
create trigger trg_recintos_sigpac_audit after insert or update or delete on public.recintos_sigpac
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- plano_fincas(): todo lo necesario para dibujar las fincas, en una llamada.
-- Contornos en GeoJSON (6 decimales, ~10 cm). Respeta RLS (security invoker).
-- ---------------------------------------------------------------------
create or replace function public.plano_fincas()
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'finca_id', f.id,
    'nombre', f.nombre,
    'recintos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', r.codigo,
        'superficie_ha', r.superficie_ha,
        'geojson', st_asgeojson(r.geom, 6)::jsonb
      ) order by r.codigo)
      from public.recintos_sigpac r where r.finca_id = f.id
    ), '[]'::jsonb),
    'zonas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', z.id,
        'nombre', z.nombre,
        'alias', z.alias,
        'especie', z.especie,
        'variedad', z.variedad,
        'edad_aprox_anios', z.edad_aprox_anios,
        'n_arboles', z.n_arboles,
        'superficie_ha', z.superficie_ha,
        'recinto_sigpac', z.recinto_sigpac
      ) order by z.nombre)
      from public.zonas z where z.finca_id = f.id and z.activa
    ), '[]'::jsonb)
  ) order by f.nombre), '[]'::jsonb)
  from public.fincas f
  where f.activa;
$$;

revoke all on function public.plano_fincas() from public, anon;
grant execute on function public.plano_fincas() to authenticated;
