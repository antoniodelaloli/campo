-- =====================================================================
-- 0030 · Álbum de fotos de la finca (versión sencilla)
--
-- Como un post de Instagram: una publicación (fecha, texto, finca o parcela)
-- con una o varias fotos. Se ordena por año y semana para ver cómo va todo
-- a lo largo del año y compararlo con otros años.
--   · semana: de 1 a 52 contando desde el 1 de enero (semana 1 = 1–7 ene).
--     Los últimos días del año (31 dic, o 30–31 en bisiesto) van en la 52.
--   · Las fotos van en el cajón privado «album» de Storage: una grande
--     (≈1600 px) y una pequeña para la cuadrícula (≈480 px), ya reducidas
--     en el móvil antes de subir.
-- Nada se borra: lo que esté mal se marca como anulado.
-- =====================================================================

create table if not exists public.album_posts (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  anio integer generated always as (extract(year from fecha)::integer) stored,
  semana integer generated always as (least(52, ((extract(doy from fecha)::integer - 1) / 7) + 1)) stored,
  texto text,
  finca_id uuid references public.fincas(id),
  zona_id uuid references public.zonas(id),
  origen text not null default 'app',
  anulado boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint album_posts_texto_largo check (texto is null or char_length(texto) <= 2000),
  constraint album_posts_origen_valido check (origen in ('app', 'conector', 'import'))
);

comment on table public.album_posts is
  'Álbum de la finca: publicaciones con fecha y texto; las fotos van en album_fotos.';

create index if not exists album_posts_anio_semana_idx on public.album_posts (anio, semana) where not anulado;

create table if not exists public.album_fotos (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.album_posts(id),
  orden integer not null default 0,
  ruta text not null,
  ruta_mini text,
  ancho integer,
  alto integer,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint album_fotos_ruta_valida check (ruta ~ '^\d{4}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$'),
  constraint album_fotos_mini_valida check (ruta_mini is null or ruta_mini ~ '^\d{4}/[0-9a-f-]{36}-mini\.jpg$')
);

comment on table public.album_fotos is 'Fotos de cada publicación del álbum (rutas del cajón «album» de Storage).';

create index if not exists album_fotos_post_idx on public.album_fotos (post_id, orden);

-- RLS -------------------------------------------------------------------
alter table public.album_posts enable row level security;
alter table public.album_fotos enable row level security;

drop policy if exists album_posts_select on public.album_posts;
create policy album_posts_select on public.album_posts
  for select to authenticated using ((select private.is_member()));
drop policy if exists album_posts_insert on public.album_posts;
create policy album_posts_insert on public.album_posts
  for insert to authenticated with check ((select private.is_writer()));
drop policy if exists album_posts_update on public.album_posts;
create policy album_posts_update on public.album_posts
  for update to authenticated using ((select private.is_writer())) with check ((select private.is_writer()));

drop policy if exists album_fotos_select on public.album_fotos;
create policy album_fotos_select on public.album_fotos
  for select to authenticated using ((select private.is_member()));
drop policy if exists album_fotos_insert on public.album_fotos;
create policy album_fotos_insert on public.album_fotos
  for insert to authenticated with check ((select private.is_writer()));

-- Permisos explícitos (los proyectos nuevos de Supabase ya no los dan solos)
grant select, insert, update on public.album_posts to authenticated;
grant select, insert on public.album_fotos to authenticated;
grant all on public.album_posts, public.album_fotos to service_role;
revoke delete, truncate on public.album_posts, public.album_fotos from authenticated;
revoke update on public.album_fotos from authenticated;
revoke all on public.album_posts, public.album_fotos from anon;

drop trigger if exists trg_album_posts_updated_at on public.album_posts;
create trigger trg_album_posts_updated_at before update on public.album_posts
  for each row execute function private.set_updated_at();

drop trigger if exists trg_album_posts_audit on public.album_posts;
create trigger trg_album_posts_audit after insert or update or delete on public.album_posts
  for each row execute function private.audit_row();

drop trigger if exists trg_album_fotos_audit on public.album_fotos;
create trigger trg_album_fotos_audit after insert or update or delete on public.album_fotos
  for each row execute function private.audit_row();

-- Cajón privado de Storage (solo leer y subir; sin cambiar ni borrar) ----
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('album', 'album', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists album_archivos_select on storage.objects;
create policy album_archivos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'album' and (select private.is_member()));

drop policy if exists album_archivos_insert on storage.objects;
create policy album_archivos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'album' and (select private.is_writer()));

-- Fin de la migración 0030
