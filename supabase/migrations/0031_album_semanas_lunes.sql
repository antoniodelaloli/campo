-- =====================================================================
-- 0031 · Álbum: semanas de lunes a domingo
--
-- En la 0030 la semana 1 era del 1 al 7 de enero, y las semanas caían de
-- jueves a miércoles (según el día en que empezara el año). Ahora son las
-- semanas del calendario (ISO 8601), de lunes a domingo, como en el móvil:
--   · semana 1 = la que tiene el primer jueves del año;
--   · unos años tienen 52 semanas y otros 53 (2026 tiene 53);
--   · los primeros o últimos días de un año pueden ir en una semana del año de
--     al lado (p. ej. el 1 de enero de 2027 va en la semana 53 de 2026).
-- Las fotos ya subidas se recolocan solas: año y semana se calculan de la fecha.
-- =====================================================================

drop index if exists public.album_posts_anio_semana_idx;

alter table public.album_posts drop column if exists semana;
alter table public.album_posts drop column if exists anio;

alter table public.album_posts
  add column anio integer generated always as (extract(isoyear from fecha)::integer) stored,
  add column semana integer generated always as (extract(week from fecha)::integer) stored;

create index if not exists album_posts_anio_semana_idx on public.album_posts (anio, semana) where not anulado;

comment on column public.album_posts.anio is 'Año de la semana (ISO 8601): puede no coincidir con el de la fecha en los primeros o últimos días.';
comment on column public.album_posts.semana is 'Semana del calendario, de lunes a domingo (ISO 8601): 1 a 52 o 53.';

-- Fin de la migración 0031
