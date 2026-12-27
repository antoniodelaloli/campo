import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "@/lib/texto";

// Cosecha de la versión sencilla (tablas «cosecha», migración 0029, y
// «cosecha_albaranes», migración 0032).
//   · Albaranes: cada camión (número, fecha, kilos, comprador) y su reparto por
//     parcela y variedad. Cuando una variedad tiene albaranes en una campaña,
//     sus KILOS salen de ellos.
//   · «cosecha», nivel «variedad»: las ventas o facturas (importe sin IVA, kilos
//     liquidados, comprador, cobros). Dan el importe y el precio; sus kilos solo
//     cuentan si esa variedad no tiene albaranes (campañas antiguas).
//   · «cosecha», nivel «parcela»: el desglose por parcela de una venta, cuando no
//     hay albaranes repartidos. No se suma encima.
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

export type RepartoAlbaran = {
  id: string;
  variedad: string;
  finca_id: string | null;
  zona_id: string | null;
  parcela: string | null;
  kg: number;
};

export type AlbaranCosecha = {
  id: string;
  numero: string;
  fecha: string;
  campana: string;
  kg: number;
  variedad: string | null;
  comprador: string | null;
  notas: string | null;
  reparto: RepartoAlbaran[];
};

export type DatosCosecha = {
  filas: FilaCosecha[];
  albaranes: AlbaranCosecha[];
  zonas: ZonaCosecha[];
  fincas: FincaCosecha[];
  error: string | null;
};

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export async function cargarCosecha(supabase: SupabaseClient): Promise<DatosCosecha> {
  const [c, a, z, f] = await Promise.all([
    supabase
      .from("cosecha")
      .select(
        "id, campana, nivel, variedad, finca_id, zona_id, parcela, superficie_ha, n_arboles, kg, importe_eur, precio_eur_kg, comprador, fecha_desde, fecha_hasta, cobrado_eur, notas, origen, created_at",
      )
      .eq("anulado", false)
      .order("campana", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("cosecha_albaranes")
      .select("id, numero, fecha, campana, kg, variedad, comprador, notas, cosecha_albaranes_reparto(id, variedad, finca_id, zona_id, parcela, kg, anulado)")
      .eq("anulado", false)
      .order("fecha", { ascending: true })
      .order("numero", { ascending: true })
      .limit(5000),
    supabase.from("zonas").select("id, finca_id, nombre, superficie_ha, n_arboles").eq("activa", true).order("nombre"),
    supabase.from("fincas").select("id, nombre").order("nombre"),
  ]);
  // Si la tabla de albaranes aún no existe (migración 0032 sin aplicar), se sigue sin ellos.
  const errorAlbaranes = a.error && !/cosecha_albaranes/.test(a.error.message) ? a.error.message : null;
  const error = c.error?.message ?? errorAlbaranes ?? z.error?.message ?? f.error?.message ?? null;
  const filas = (c.data ?? []).map((r) => ({
    ...(r as FilaCosecha),
    superficie_ha: num(r.superficie_ha),
    n_arboles: num(r.n_arboles),
    kg: Number(r.kg),
    importe_eur: num(r.importe_eur),
    precio_eur_kg: num(r.precio_eur_kg),
    cobrado_eur: num(r.cobrado_eur),
  }));
  type FilaAlbaran = Omit<AlbaranCosecha, "reparto"> & {
    cosecha_albaranes_reparto: (RepartoAlbaran & { anulado: boolean })[] | null;
  };
  const albaranes = ((a.error ? [] : (a.data ?? [])) as unknown as FilaAlbaran[]).map(({ cosecha_albaranes_reparto, ...r }) => ({
    ...r,
    kg: Number(r.kg),
    reparto: (cosecha_albaranes_reparto ?? [])
      .filter((l) => !l.anulado)
      .map((l) => ({ id: l.id, variedad: l.variedad, finca_id: l.finca_id, zona_id: l.zona_id, parcela: l.parcela, kg: Number(l.kg) })),
  }));
  const zonas = (z.data ?? []).map((r) => ({
    ...(r as ZonaCosecha),
    superficie_ha: num(r.superficie_ha),
    n_arboles: num(r.n_arboles),
  }));
  return { filas, albaranes, zonas, fincas: (f.data ?? []) as FincaCosecha[], error };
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
export function listaCampanas(filas: FilaCosecha[], hoy: string, albaranes: AlbaranCosecha[] = []) {
  const s = new Set([...filas.map((f) => f.campana), ...albaranes.map((a) => a.campana)]);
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

export const SIN_VARIEDAD = "Sin variedad";

/** Un trozo de albarán: el albarán entero o una línea de su reparto. */
type Pieza = {
  campana: string;
  variedad: string;
  finca_id: string | null;
  zona_id: string | null;
  parcela: string | null;
  kg: number;
  fecha: string;
  comprador: string | null;
  albaran: string;
  repartida: boolean;
};

function piezasDe(albaranes: AlbaranCosecha[]): Pieza[] {
  return albaranes.flatMap((a): Pieza[] => {
    const base = { campana: a.campana, fecha: a.fecha, comprador: a.comprador, albaran: a.id };
    if (a.reparto.length)
      return a.reparto.map((l) => ({ ...base, variedad: l.variedad, finca_id: l.finca_id, zona_id: l.zona_id, parcela: l.parcela, kg: l.kg, repartida: true }));
    return [{ ...base, variedad: a.variedad?.trim() || SIN_VARIEDAD, finca_id: null, zona_id: null, parcela: null, kg: a.kg, repartida: false }];
  });
}

/** Lo que entra en los cálculos: ventas (nivel «variedad»), desglose (nivel «parcela») y trozos de albarán. */
type Base = { ventas: FilaCosecha[]; desglose: FilaCosecha[]; piezas: Pieza[] };

function baseDe(datos: Pick<DatosCosecha, "filas" | "albaranes">): Base {
  return {
    ventas: datos.filas.filter((f) => f.nivel === "variedad"),
    desglose: datos.filas.filter((f) => f.nivel === "parcela"),
    piezas: piezasDe(datos.albaranes),
  };
}

const deCampana = (b: Base, campana: string, clave?: string): Base => {
  const ok = (x: { campana: string; variedad: string }) => x.campana === campana && (clave == null || normalizar(x.variedad) === clave);
  return { ventas: b.ventas.filter(ok), desglose: b.desglose.filter(ok), piezas: b.piezas.filter(ok) };
};

export type Totales = {
  /** kilos recolectados: de los albaranes, o de las ventas si no hay albaranes */
  kg: number;
  /** kilos de los albaranes (0 si no hay) */
  kgAlbaranes: number;
  /** kilos que dicen las ventas o liquidaciones */
  kgFacturados: number;
  albaranes: number;
  /** kilos de albaranes sin repartir por parcela */
  kgSinRepartir: number;
  importe: number | null;
  precio: number | null;
  superficie: number | null;
  kgHa: number | null;
  arboles: number | null;
  kgArbol: number | null;
  cobrado: number | null;
  /** importe sin cobrar de lo que tiene el cobro apuntado */
  pendiente: number | null;
  /** ventas con importe pero sin saber si están cobradas */
  sinDatoCobro: number;
  compradores: string[];
  desde: string | null;
  hasta: string | null;
  apuntes: number;
};

/** Kilos de un conjunto: por variedad, de los albaranes si los hay; si no, de las ventas. */
function kilos(b: Base) {
  const claves = new Set([...b.ventas, ...b.piezas].map((x) => normalizar(x.variedad)));
  let kg = 0;
  for (const k of claves) {
    const p = b.piezas.filter((x) => normalizar(x.variedad) === k);
    kg += p.length ? p.reduce((s, x) => s + x.kg, 0) : b.ventas.filter((x) => normalizar(x.variedad) === k).reduce((s, x) => s + x.kg, 0);
  }
  return kg;
}

function totalesDe(b: Base, superficie: number | null, arboles: number | null): Totales {
  const { ventas, piezas } = b;
  const kg = kilos(b);
  const conImporte = ventas.filter((f) => f.importe_eur != null);
  const importe = conImporte.length ? conImporte.reduce((s, f) => s + (f.importe_eur ?? 0), 0) : null;
  const kgConImporte = conImporte.reduce((s, f) => s + f.kg, 0);
  const conCobro = conImporte.filter((f) => f.cobrado_eur != null);
  const cobrado = conCobro.length ? conCobro.reduce((s, f) => s + (f.cobrado_eur ?? 0), 0) : null;
  const pendiente = conCobro.length
    ? conCobro.reduce((s, f) => s + Math.max(0, (f.importe_eur ?? 0) - (f.cobrado_eur ?? 0)), 0)
    : null;
  const fechas = [...ventas.flatMap((f) => [f.fecha_desde, f.fecha_hasta]), ...piezas.map((p) => p.fecha)]
    .filter((d): d is string => !!d)
    .sort();
  const albaranes = new Set(piezas.map((p) => p.albaran)).size;
  return {
    kg,
    kgAlbaranes: piezas.reduce((s, p) => s + p.kg, 0),
    kgFacturados: ventas.reduce((s, f) => s + f.kg, 0),
    albaranes,
    kgSinRepartir: piezas.filter((p) => !p.repartida).reduce((s, p) => s + p.kg, 0),
    importe,
    // €/kg de lo liquidado; si la venta no dice kilos, sobre los recolectados
    precio: div(importe, kgConImporte || (importe != null ? kg : null)),
    superficie,
    kgHa: div(kg, superficie),
    arboles,
    kgArbol: div(kg, arboles),
    cobrado,
    pendiente,
    sinDatoCobro: conImporte.length - conCobro.length,
    compradores: [...new Set([...ventas, ...piezas].map((f) => f.comprador?.trim()).filter((c): c is string => !!c))],
    desde: fechas[0] ?? null,
    hasta: fechas.at(-1) ?? null,
    apuntes: ventas.length + albaranes,
  };
}

/** Hectáreas y árboles de una variedad: de sus ventas, o de la última campaña que los tenga (son los mismos árboles). */
function superficieVariedad(b: Base, campana: string, clave: string) {
  const conDatos = (fs: FilaCosecha[]) => ({
    superficie: sumaCompleta(fs.map((f) => f.superficie_ha)),
    arboles: sumaCompleta(fs.map((f) => f.n_arboles)),
  });
  const propias = conDatos(b.ventas.filter((f) => f.campana === campana && normalizar(f.variedad) === clave));
  const anteriores = [...new Set(b.ventas.map((f) => f.campana))].filter((c) => c < campana).sort().reverse();
  let { superficie, arboles } = propias;
  for (const c of anteriores) {
    if (superficie != null && arboles != null) break;
    const d = conDatos(b.ventas.filter((f) => f.campana === c && normalizar(f.variedad) === clave));
    superficie ??= d.superficie;
    arboles ??= d.arboles;
  }
  return { superficie, arboles };
}

export type LineaVariedad = Totales & { variedad: string; clave: string; anterior: Totales | null };

function lineasVariedad(b: Base, campana: string): LineaVariedad[] {
  const delAnio = deCampana(b, campana);
  const nombres = new Map<string, string>();
  for (const x of [...delAnio.ventas, ...delAnio.piezas]) if (!nombres.has(normalizar(x.variedad))) nombres.set(normalizar(x.variedad), x.variedad);
  const anterior = campanaAnterior(campana);
  return [...nombres.entries()]
    .map(([clave, variedad]) => {
      const s = superficieVariedad(b, campana, clave);
      const previa = deCampana(b, anterior, clave);
      const sa = superficieVariedad(b, anterior, clave);
      return {
        ...totalesDe(deCampana(b, campana, clave), s.superficie, s.arboles),
        variedad,
        clave,
        anterior: previa.ventas.length || previa.piezas.length ? totalesDe(previa, sa.superficie, sa.arboles) : null,
      };
    })
    .sort((a, b2) => b2.kg - a.kg);
}

/** Por variedad, con la misma variedad de la campaña anterior para comparar. */
export function porVariedad(datos: Pick<DatosCosecha, "filas" | "albaranes">, campana: string): LineaVariedad[] {
  return lineasVariedad(baseDe(datos), campana);
}

/** Totales de una campaña (ventas y albaranes; las hectáreas, si todas las variedades las tienen). */
export function totalesCampana(datos: Pick<DatosCosecha, "filas" | "albaranes">, campana: string): Totales {
  const b = baseDe(datos);
  // Con kilos sin variedad no se puede dar el rendimiento de la campaña (sus hectáreas no se saben).
  const lineas = lineasVariedad(b, campana);
  return totalesDe(
    deCampana(b, campana),
    sumaCompleta(lineas.map((l) => l.superficie)),
    sumaCompleta(lineas.map((l) => l.arboles)),
  );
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
  /** de dónde salen los kilos */
  origen: "albaranes" | "ventas";
  anteriorKg: number | null;
};

type TrozoParcela = {
  variedad: string;
  finca_id: string | null;
  zona_id: string | null;
  parcela: string | null;
  kg: number;
  importe_eur: number | null;
  superficie_ha: number | null;
  n_arboles: number | null;
};

/**
 * Por parcela. Para cada variedad: el reparto de sus albaranes; si no lo tiene,
 * el desglose de sus ventas; si tampoco, las ventas que ya dicen de qué parcela
 * son. Se agrupa por zona (los trozos de una misma zona van juntos, con sus árboles).
 */
function lineasParcela(b: Base, campana: string, zonas: ZonaCosecha[], fincas: FincaCosecha[]) {
  const zona = new Map(zonas.map((z) => [z.id, z]));
  const finca = new Map(fincas.map((f) => [f.id, f.nombre]));
  const delAnio = deCampana(b, campana);
  const variedades = new Set([...delAnio.ventas, ...delAnio.desglose, ...delAnio.piezas].map((f) => normalizar(f.variedad)));
  const usadas: (TrozoParcela & { origen: LineaParcela["origen"] })[] = [];
  for (const v of variedades) {
    const deV = <T extends { variedad: string }>(xs: T[]) => xs.filter((x) => normalizar(x.variedad) === v);
    const repartidas = deV(delAnio.piezas).filter((p) => p.repartida && (p.zona_id || p.parcela || p.finca_id));
    if (repartidas.length) {
      usadas.push(...repartidas.map((p) => ({ ...p, importe_eur: null, superficie_ha: null, n_arboles: null, origen: "albaranes" as const })));
      continue;
    }
    const desglose = deV(delAnio.desglose);
    const conSitio = desglose.length ? desglose : deV(delAnio.ventas).filter((f) => f.zona_id || f.parcela);
    usadas.push(...conSitio.map((f) => ({ ...f, origen: "ventas" as const })));
  }
  const grupos = new Map<string, typeof usadas>();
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
      parcela: z?.nombre ?? fs[0].parcela ?? (fincaId ? "Toda la finca" : "Sin parcela"),
      variedad: fs[0].variedad,
      kg,
      importe,
      superficie,
      kgHa: div(kg, superficie),
      arboles,
      kgArbol: div(kg, arboles),
      trozos: fs.length,
      origen: fs[0].origen,
      anteriorKg: null as number | null,
    };
  });
}

export function porParcela(datos: DatosCosecha, campana: string): LineaParcela[] {
  const b = baseDe(datos);
  const antes = new Map(lineasParcela(b, campanaAnterior(campana), datos.zonas, datos.fincas).map((l) => [l.clave, l.kg]));
  return lineasParcela(b, campana, datos.zonas, datos.fincas)
    .map((l) => ({ ...l, anteriorKg: antes.get(l.clave) ?? null }))
    .sort((a, b2) => (a.finca ?? "").localeCompare(b2.finca ?? "") || b2.kg - a.kg);
}

export type CeldaComparativa = { kg: number; importe: number | null } | null;

/** Tabla variedad × campaña (kg e importe) para comparar todos los años. */
export function comparativa(datos: Pick<DatosCosecha, "filas" | "albaranes">, campanas: string[]) {
  const b = baseDe(datos);
  const conDatos = campanas.filter((c) => b.ventas.some((f) => f.campana === c) || b.piezas.some((p) => p.campana === c)).sort();
  const nombres = new Map<string, string>();
  for (const f of [...b.ventas, ...b.piezas]) if (!nombres.has(normalizar(f.variedad))) nombres.set(normalizar(f.variedad), f.variedad);
  const celda = (clave: string | null, campana: string): CeldaComparativa => {
    const d = deCampana(b, campana, clave ?? undefined);
    if (!d.ventas.length && !d.piezas.length) return null;
    const t = totalesDe(d, null, null);
    return { kg: t.kg, importe: t.importe };
  };
  const lineas = [...nombres.entries()]
    .map(([clave, variedad]) => ({ variedad, celdas: conDatos.map((c) => celda(clave, c)) }))
    .sort((a, b2) => (b2.celdas.at(-1)?.kg ?? 0) - (a.celdas.at(-1)?.kg ?? 0));
  return { campanas: conDatos, lineas, total: conDatos.map((c) => celda(null, c)) };
}

/** Albaranes de una campaña, del más reciente al más antiguo. */
export function albaranesDeCampana(datos: Pick<DatosCosecha, "albaranes">, campana: string) {
  return datos.albaranes.filter((a) => a.campana === campana).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));
}
