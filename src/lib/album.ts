import type { SupabaseClient } from "@supabase/supabase-js";

// Álbum de fotos de la finca (migraciones 0030 y 0031): publicaciones con fecha,
// texto y fotos, ordenadas por año y semana del calendario (de lunes a domingo,
// ISO 8601: 52 o 53 semanas por año).

export const CAJON_ALBUM = "album";
export const MAX_FOTOS_POST = 10;

const DIA = 86_400_000;

/** Lunes (en UTC) de la semana 1 de un año: la semana que tiene el 4 de enero. */
function lunesSemana1(anio: number) {
  const cuatro = Date.UTC(anio, 0, 4);
  const diaSemana = (new Date(cuatro).getUTCDay() + 6) % 7; // 0 = lunes
  return cuatro - diaSemana * DIA;
}

/** Año y semana del calendario (de lunes a domingo) de una fecha AAAA-MM-DD. */
export function semanaISO(fechaISO: string) {
  const [y, m, d] = fechaISO.slice(0, 10).split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  let anio = y;
  if (t >= lunesSemana1(y + 1)) anio = y + 1;
  else if (t < lunesSemana1(y)) anio = y - 1;
  return { anio, semana: Math.floor((t - lunesSemana1(anio)) / (7 * DIA)) + 1 };
}

/** Semana del calendario de una fecha (de lunes a domingo). */
export function semanaDe(fechaISO: string) {
  return semanaISO(fechaISO).semana;
}

/** Cuántas semanas tiene un año: 52 o 53. */
export function semanasDelAnio(anio: number) {
  return Math.round((lunesSemana1(anio + 1) - lunesSemana1(anio)) / (7 * DIA));
}

/** Lunes y domingo (AAAA-MM-DD) de una semana del año. */
export function diasDeSemana(anio: number, semana: number) {
  const lunes = lunesSemana1(anio) + (semana - 1) * 7 * DIA;
  return {
    desde: new Date(lunes).toISOString().slice(0, 10),
    hasta: new Date(lunes + 6 * DIA).toISOString().slice(0, 10),
  };
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «7–13 dic», «29 ene – 4 feb» o «28 dic – 3 ene 2027» (si cambia de año). */
export function textoSemana(anio: number, semana: number) {
  const { desde, hasta } = diasDeSemana(anio, semana);
  const [y1, m1, d1] = desde.split("-").map(Number);
  const [y2, m2, d2] = hasta.split("-").map(Number);
  if (y1 !== y2) return `${d1} ${MESES[m1 - 1]} ${y1} – ${d2} ${MESES[m2 - 1]} ${y2}`;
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
