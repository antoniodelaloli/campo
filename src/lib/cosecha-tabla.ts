import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "@/lib/texto";

// Cosecha de la versión sencilla (tabla «cosecha», migración 0029).
// Cada fila es lo vendido de una variedad en una campaña:
//   · nivel «variedad»: lo que cuenta en los totales (kg, importe sin IVA, comprador…).
//   · nivel «parcela»: el desglose por parcela, cuando se sabe. No se suma encima.
// Aquí solo se lee y se calcula; la pantalla y el conector usan lo mismo.

export type FilaCosecha = {
  id: string;
  campana: string;
  nivel: "variedad" | "parcela";
  variedad: string;
  finca_id: string | null;
  zona_id: string | null;
  parcela: string | null;
  superficie_ha: number | null;
  n_arboles: number | null;
  kg: number;
  importe_eur: number | null;
  precio_eur_kg: number | null;
  comprador: string | null;
  fecha_desde: string | null;
  fecha_hasta: string | null;
  cobrado_eur: number | null;
  notas: string | null;
  origen: string;
  created_at: string;
};

export type ZonaCosecha = {
  id: string;
  finca_id: string;
  nombre: string;
  superficie_ha: number | null;
  n_arboles: number | null;
};

export type FincaCosecha = { id: string; nombre: string };

export type DatosCosecha = {
  filas: FilaCosecha[];
  zonas: ZonaCosecha[];
  fincas: FincaCosecha[];
  error: string | null;
};

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export async function cargarCosecha(supabase: SupabaseClient): Promise<DatosCosecha> {
  const [c, z, f] = await Promise.all([
    supabase
      .from("cosecha")
      .select(
        "id, campana, nivel, variedad, finca_id, zona_id, parcela, superficie_ha, n_arboles, kg, importe_eur, precio_eur_kg, comprador, fecha_desde, fecha_hasta, cobrado_eur, notas, origen, created_at",
      )
      .eq("anulado", false)
      .order("campana", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase.from("zonas").select("id, finca_id, nombre, superficie_ha, n_arboles").eq("activa", true).order("nombre"),
    supabase.from("fincas").select("id, nombre").order("nombre"),
  ]);
  const error = c.error?.message ?? z.error?.message ?? f.error?.message ?? null;
  const filas = (c.data ?? []).map((r) => ({
    ...(r as FilaCosecha),
    superficie_ha: num(r.superficie_ha),
    n_arboles: num(r.n_arboles),
    kg: Number(r.kg),
    importe_eur: num(r.importe_eur),
    precio_eur_kg: num(r.precio_eur_kg),
    cobrado_eur: num(r.cobrado_eur),
  }));
  const zonas = (z.data ?? []).map((r) => ({
    ...(r as ZonaCosecha),
    superficie_ha: num(r.superficie_ha),
    n_arboles: num(r.n_arboles),
  }));
  return { filas, zonas, fincas: (f.data ?? []) as FincaCosecha[], error };
}

// ------------------------------------------------------------------
// Campañas
// ------------------------------------------------------------------

/** Campaña de cítricos de una fecha: de septiembre a agosto («2026/27»). */
export function campanaDeFecha(fechaISO: string) {
  const y = Number(fechaISO.slice(0, 4));
  const m = Number(fechaISO.slice(5, 7));
  const inicio = m >= 9 ? y : y - 1;
  return `${inicio}/${String((inicio + 1) % 100).padStart(2, "0")}`;
}

/** «2025/26» → «2024/25». */
export function campanaAnterior(campana: string) {
  const y = Number(campana.slice(0, 4)) - 1;
  return `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
}

/** Campañas con datos y la de ahora, de la más nueva a la más vieja. */
export function listaCampanas(filas: FilaCosecha[], hoy: string) {
  const s = new Set(filas.map((f) => f.campana));
  s.add(campanaDeFecha(hoy));
  return [...s].sort().reverse();
}

// ------------------------------------------------------------------
// Cálculos
// ------------------------------------------------------------------

export type Variacion = { abs: number; pct: number | null } | null;

export function variacion(actual: number | null, anterior: number | null): Variacion {
  if (actual == null || anterior == null) return null;
  return { abs: actual - anterior, pct: anterior === 0 ? null : ((actual - anterior) / anterior) * 100 };
}

const div = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : a / b);

/** Suma que se queda en null si falta algún dato (para no dar totales a medias). */
function sumaCompleta(valores: (number | null)[]) {
  if (valores.length === 0 || valores.some((v) => v == null)) return null;
  return valores.reduce<number>((s, v) => s + (v as number), 0);
}

export type Totales = {
  kg: number;
  importe: number | null;
  precio: number | null;
  superficie: number | null;
  kgHa: number | null;
  arboles: number | null;
  kgArbol: number | null;
  cobrado: number | null;
  /** importe sin cobrar de lo que tiene el cobro apuntado */
  pendiente: number | null;
  /** apuntes con importe pero sin saber si está cobrado */
  sinDatoCobro: number;
  compradores: string[];
  desde: string | null;
  hasta: string | null;
  apuntes: number;
};

function totalesDe(filas: FilaCosecha[]): Totales {
  const kg = filas.reduce((s, f) => s + f.kg, 0);
  const conImporte = filas.filter((f) => f.importe_eur != null);
  const importe = conImporte.length ? conImporte.reduce((s, f) => s + (f.importe_eur ?? 0), 0) : null;
  const kgConImporte = conImporte.reduce((s, f) => s + f.kg, 0);
  const superficie = sumaCompleta(filas.map((f) => f.superficie_ha));
  const arboles = sumaCompleta(filas.map((f) => f.n_arboles));
  const conCobro = conImporte.filter((f) => f.cobrado_eur != null);
  const cobrado = conCobro.length ? conCobro.reduce((s, f) => s + (f.cobrado_eur ?? 0), 0) : null;
  const pendiente = conCobro.length
    ? conCobro.reduce((s, f) => s + Math.max(0, (f.importe_eur ?? 0) - (f.cobrado_eur ?? 0)), 0)
    : null;
  const fechas = filas.flatMap((f) => [f.fecha_desde, f.fecha_hasta]).filter((d): d is string => !!d).sort();
  return {
    kg,
    importe,
    precio: div(importe, kgConImporte),
    superficie,
    kgHa: div(kg, superficie),
    arboles,
    kgArbol: div(kg, arboles),
    cobrado,
    pendiente,
    sinDatoCobro: conImporte.length - conCobro.length,
    compradores: [...new Set(filas.map((f) => f.comprador?.trim()).filter((c): c is string => !!c))],
    desde: fechas[0] ?? null,
    hasta: fechas.at(-1) ?? null,
    apuntes: filas.length,
  };
}

const deCampana = (filas: FilaCosecha[], campana: string, nivel: FilaCosecha["nivel"]) =>
  filas.filter((f) => f.campana === campana && f.nivel === nivel);

/** Totales de una campaña (solo las filas de nivel «variedad»). */
export function totalesCampana(filas: FilaCosecha[], campana: string): Totales {
  return totalesDe(deCampana(filas, campana, "variedad"));
}

export type LineaVariedad = Totales & { variedad: string; clave: string; anterior: Totales | null };

/** Por variedad, con la misma variedad de la campaña anterior para comparar. */
export function porVariedad(filas: FilaCosecha[], campana: string): LineaVariedad[] {
  const grupos = new Map<string, FilaCosecha[]>();
  for (const f of deCampana(filas, campana, "variedad")) {
    const k = normalizar(f.variedad);
    grupos.set(k, [...(grupos.get(k) ?? []), f]);
  }
  const previas = deCampana(filas, campanaAnterior(campana), "variedad");
  return [...grupos.entries()]
    .map(([clave, fs]) => {
      const antes = previas.filter((p) => normalizar(p.variedad) === clave);
      return {
        ...totalesDe(fs),
        variedad: fs[0].variedad,
        clave,
        anterior: antes.length ? totalesDe(antes) : null,
      };
    })
    .sort((a, b) => b.kg - a.kg);
}

export type LineaParcela = {
  clave: string;
  finca: string | null;
  parcela: string;
  variedad: string;
  kg: number;
  importe: number | null;
  superficie: number | null;
  kgHa: number | null;
  arboles: number | null;
  kgArbol: number | null;
  trozos: number;
  anteriorKg: number | null;
};

/**
 * Por parcela. Para cada variedad se usa su desglose por parcela; si no lo tiene,
 * las filas de la variedad que ya dicen de qué parcela son. Se agrupa por zona
 * (los trozos de una misma zona van juntos, con sus árboles).
 */
function lineasParcela(filas: FilaCosecha[], campana: string, zonas: ZonaCosecha[], fincas: FincaCosecha[]) {
  const zona = new Map(zonas.map((z) => [z.id, z]));
  const finca = new Map(fincas.map((f) => [f.id, f.nombre]));
  const delCampo = filas.filter((f) => f.campana === campana);
  const variedades = new Set(delCampo.map((f) => normalizar(f.variedad)));
  const usadas: FilaCosecha[] = [];
  for (const v of variedades) {
    const desglose = delCampo.filter((f) => f.nivel === "parcela" && normalizar(f.variedad) === v);
    if (desglose.length) usadas.push(...desglose);
    else usadas.push(...delCampo.filter((f) => f.nivel === "variedad" && normalizar(f.variedad) === v && (f.zona_id || f.parcela)));
  }
  const grupos = new Map<string, FilaCosecha[]>();
  for (const f of usadas) {
    const k = `${normalizar(f.variedad)}|${f.zona_id ?? `${f.finca_id ?? ""}:${normalizar(f.parcela ?? "")}`}`;
    grupos.set(k, [...(grupos.get(k) ?? []), f]);
  }
  return [...grupos.entries()].map(([clave, fs]) => {
    const z = fs[0].zona_id ? zona.get(fs[0].zona_id) : undefined;
    const fincaId = z?.finca_id ?? fs[0].finca_id;
    const kg = fs.reduce((s, f) => s + f.kg, 0);
    const importe = sumaCompleta(fs.map((f) => f.importe_eur));
    const superficie = sumaCompleta(fs.map((f) => f.superficie_ha)) ?? z?.superficie_ha ?? null;
    const arboles = sumaCompleta(fs.map((f) => f.n_arboles)) ?? z?.n_arboles ?? null;
    return {
      clave,
      finca: fincaId ? (finca.get(fincaId) ?? null) : null,
      parcela: z?.nombre ?? fs[0].parcela ?? "Sin parcela",
      variedad: fs[0].variedad,
      kg,
      importe,
      superficie,
      kgHa: div(kg, superficie),
      arboles,
      kgArbol: div(kg, arboles),
      trozos: fs.length,
      anteriorKg: null as number | null,
    };
  });
}

export function porParcela(filas: FilaCosecha[], campana: string, zonas: ZonaCosecha[], fincas: FincaCosecha[]): LineaParcela[] {
  const antes = new Map(lineasParcela(filas, campanaAnterior(campana), zonas, fincas).map((l) => [l.clave, l.kg]));
  return lineasParcela(filas, campana, zonas, fincas)
    .map((l) => ({ ...l, anteriorKg: antes.get(l.clave) ?? null }))
    .sort((a, b) => (a.finca ?? "").localeCompare(b.finca ?? "") || b.kg - a.kg);
}

export type CeldaComparativa = { kg: number; importe: number | null } | null;

/** Tabla variedad × campaña (kg e importe) para comparar todos los años. */
export function comparativa(filas: FilaCosecha[], campanas: string[]) {
  const conDatos = campanas.filter((c) => filas.some((f) => f.campana === c && f.nivel === "variedad")).sort();
  const nombres = new Map<string, string>();
  for (const f of filas) if (f.nivel === "variedad" && !nombres.has(normalizar(f.variedad))) nombres.set(normalizar(f.variedad), f.variedad);
  const celda = (clave: string | null, campana: string): CeldaComparativa => {
    const fs = deCampana(filas, campana, "variedad").filter((f) => clave == null || normalizar(f.variedad) === clave);
    if (!fs.length) return null;
    const t = totalesDe(fs);
    return { kg: t.kg, importe: t.importe };
  };
  const lineas = [...nombres.entries()]
    .map(([clave, variedad]) => ({ variedad, celdas: conDatos.map((c) => celda(clave, c)) }))
    .sort((a, b) => (b.celdas.at(-1)?.kg ?? 0) - (a.celdas.at(-1)?.kg ?? 0));
  return { campanas: conDatos, lineas, total: conDatos.map((c) => celda(null, c)) };
}
