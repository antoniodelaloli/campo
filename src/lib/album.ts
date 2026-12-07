import type { SupabaseClient } from "@supabase/supabase-js";

// Álbum de fotos de la finca (migración 0030): publicaciones con fecha, texto y
// fotos, ordenadas por año y semana (1–52 contando desde el 1 de enero).

export const CAJON_ALBUM = "album";
export const MAX_FOTOS_POST = 10;

/** Semana del año de una fecha AAAA-MM-DD: 1 = 1–7 de enero; los últimos días van en la 52. */
export function semanaDe(fechaISO: string) {
  const [y, m, d] = fechaISO.slice(0, 10).split("-").map(Number);
  const dia = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000);
  return Math.min(52, Math.floor(dia / 7) + 1);
}

/** Primer y último día (AAAA-MM-DD) de una semana del año. */
export function diasDeSemana(anio: number, semana: number) {
  const desde = new Date(Date.UTC(anio, 0, 1 + (semana - 1) * 7));
  const hasta = semana === 52 ? new Date(Date.UTC(anio, 11, 31)) : new Date(Date.UTC(anio, 0, 7 + (semana - 1) * 7));
  return { desde: desde.toISOString().slice(0, 10), hasta: hasta.toISOString().slice(0, 10) };
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «3–9 dic» o «29 ene – 4 feb». */
export function textoSemana(anio: number, semana: number) {
  const { desde, hasta } = diasDeSemana(anio, semana);
  const [, m1, d1] = desde.split("-").map(Number);
  const [, m2, d2] = hasta.split("-").map(Number);
  return m1 === m2 ? `${d1}–${d2} ${MESES[m2 - 1]}` : `${d1} ${MESES[m1 - 1]} – ${d2} ${MESES[m2 - 1]}`;
}

export type FotoAlbum = {
  id: string;
  orden: number;
  ancho: number | null;
  alto: number | null;
  url: string | null;
  urlMini: string | null;
};

export type PostAlbum = {
  id: string;
  fecha: string;
  anio: number;
  semana: number;
  texto: string | null;
  finca: string | null;
  zona: string | null;
  quien: string | null;
  fotos: FotoAlbum[];
};

type FilaPost = {
  id: string;
  fecha: string;
  anio: number;
  semana: number;
  texto: string | null;
  fincas: { nombre: string } | null;
  zonas: { nombre: string } | null;
  profiles: { nombre: string | null } | null;
  album_fotos: { id: string; orden: number; ruta: string; ruta_mini: string | null; ancho: number | null; alto: number | null }[];
};

/** Qué hay en el álbum: cuántas publicaciones por año y semana (para las carpetas). */
export async function indiceAlbum(supabase: SupabaseClient) {
  const { data, error } = await supabase.from("album_posts").select("anio, semana").eq("anulado", false).limit(20000);
  const porAnio = new Map<number, Map<number, number>>();
  for (const f of (data ?? []) as { anio: number; semana: number }[]) {
    const semanas = porAnio.get(f.anio) ?? new Map<number, number>();
    semanas.set(f.semana, (semanas.get(f.semana) ?? 0) + 1);
    porAnio.set(f.anio, semanas);
  }
  return { porAnio, error: error?.message ?? null };
}

/**
 * Publicaciones de un año (o de una semana de todos los años), con enlaces
 * temporales a sus fotos (6 horas).
 */
export async function cargarAlbum(
  supabase: SupabaseClient,
  filtro: { anio: number } | { semana: number },
): Promise<{ posts: PostAlbum[]; error: string | null }> {
  let q = supabase
    .from("album_posts")
    .select(
      "id, fecha, anio, semana, texto, fincas(nombre), zonas(nombre), profiles:created_by(nombre), album_fotos(id, orden, ruta, ruta_mini, ancho, alto)",
    )
    .eq("anulado", false)
    .order("fecha", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);
  q = "anio" in filtro ? q.eq("anio", filtro.anio) : q.eq("semana", filtro.semana);
  const { data, error } = await q;
  if (error) return { posts: [], error: error.message };
  const filas = (data ?? []) as unknown as FilaPost[];

  const rutas = filas.flatMap((p) => p.album_fotos.flatMap((f) => [f.ruta, f.ruta_mini].filter((r): r is string => !!r)));
  const enlace = new Map<string, string>();
  for (let i = 0; i < rutas.length; i += 500) {
    const { data: firmadas } = await supabase.storage.from(CAJON_ALBUM).createSignedUrls(rutas.slice(i, i + 500), 6 * 3600);
    for (const f of firmadas ?? []) if (f.path && f.signedUrl) enlace.set(f.path, f.signedUrl);
  }

  return {
    posts: filas.map((p) => ({
      id: p.id,
      fecha: p.fecha,
      anio: p.anio,
      semana: p.semana,
      texto: p.texto,
      finca: p.fincas?.nombre ?? null,
      zona: p.zonas?.nombre ?? null,
      quien: p.profiles?.nombre ?? null,
      fotos: [...p.album_fotos]
        .sort((a, b) => a.orden - b.orden)
        .map((f) => {
          const url = enlace.get(f.ruta) ?? null;
          return {
            id: f.id,
            orden: f.orden,
            ancho: f.ancho,
            alto: f.alto,
            url,
            urlMini: (f.ruta_mini && enlace.get(f.ruta_mini)) || url,
          };
        }),
    })),
    error: null,
  };
}
