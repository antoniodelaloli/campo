import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "@/lib/texto";
import { campanaDeFecha, claveVariedad } from "@/lib/cosecha-tabla";

// Albaranes de recolección de la versión sencilla (migración 0032): apuntar,
// repartir por parcela y anular. Lo usan el conector y la pantalla de Cosecha.
// Nada se borra: un reparto nuevo anula el anterior; un albarán mal apuntado se anula.

export type Sitio = { finca_id: string | null; zona_id: string | null; parcela_id: string | null; parcela: string | null };

export type LineaRepartoEntrada = { lugar?: string | null; sitio?: Sitio | null; variedad?: string | null; kg: number };

export type LineaRepartoLista = Sitio & { variedad: string; kg: number };

type FilaLugar = { tipo: "finca" | "zona" | "sector"; id: string; finca_id: string; nombre: string };

/** Número de albarán comparable: sin espacios ni mayúsculas, y «009» = «9». */
export function claveNumero(numero: string) {
  return numero.trim().toLowerCase().replace(/\s+/g, "").replace(/^0+(?=\d)/, "");
}

type FilaParcela = { id: string; finca_id: string; nombre: string; alias: string[] | null };

const claveSitio = (v: string) => normalizar(v).replace(/\s+/g, " ").trim();

/**
 * De «Alcalá», «Haza Paco» o «La Banda» a su parcela agrícola, su zona o su finca.
 * La parcela manda: «Haza Paco» es una parcela aunque la rieguen dos sectores
 * (alta y baja). Si no se encuentra nada, se guarda el nombre tal cual.
 */
export async function resolverSitio(supabase: SupabaseClient, lugar: string | null | undefined) {
  const vacio: Sitio = { finca_id: null, zona_id: null, parcela_id: null, parcela: null };
  if (!lugar?.trim()) return { sitio: vacio, error: null as string | null };
  const texto = lugar.trim();
  const k = claveSitio(texto);

  // 1. Una parcela con ese nombre o apodo
  const { data: dp } = await supabase.from("parcelas").select("id, finca_id, nombre, alias").eq("activa", true);
  const parcelas = (dp ?? []) as FilaParcela[];
  const iguales = parcelas.filter((p) => [p.nombre, ...(p.alias ?? [])].some((n) => claveSitio(n) === k));
  if (iguales.length === 1) return { sitio: { ...vacio, finca_id: iguales[0].finca_id, parcela_id: iguales[0].id }, error: null };

  // 2. Zonas o sectores (y su parcela)
  const { data, error } = await supabase.rpc("resolver_ubicacion", { q: texto });
  if (error) return { sitio: vacio, error: `No se pudo buscar el sitio: ${error.message}` };
  const filas = (data ?? []) as FilaLugar[];
  const zonas = filas.filter((f) => f.tipo === "zona");
  const fincas = filas.filter((f) => f.tipo === "finca");
  const parcelaDeZona = new Map<string, string | null>();
  if (zonas.length) {
    const { data: dz } = await supabase.from("zonas").select("id, parcela_id").in("id", zonas.map((z) => z.id));
    for (const z of (dz ?? []) as { id: string; parcela_id: string | null }[]) parcelaDeZona.set(z.id, z.parcela_id);
  }
  if (zonas.length === 1)
    return {
      sitio: { ...vacio, finca_id: zonas[0].finca_id, zona_id: zonas[0].id, parcela_id: parcelaDeZona.get(zonas[0].id) ?? null },
      error: null,
    };
  if (zonas.length > 1) {
    // Varias zonas de la misma parcela (p. ej. «alta» y «baja»): la parcela.
    const deParcela = new Set(zonas.map((z) => parcelaDeZona.get(z.id) ?? null));
    if (deParcela.size === 1 && !deParcela.has(null)) {
      const pid = [...deParcela][0]!;
      return { sitio: { ...vacio, finca_id: zonas[0].finca_id, parcela_id: pid }, error: null };
    }
  }

  // 3. Una parcela cuyo nombre empieza igual («Haza Paco alta» → Haza Paco)
  const empiezan = parcelas.filter((p) => k.startsWith(`${claveSitio(p.nombre)} `));
  if (empiezan.length === 1) return { sitio: { ...vacio, finca_id: empiezan[0].finca_id, parcela_id: empiezan[0].id }, error: null };

  if (zonas.length === 0 && fincas.length === 1) return { sitio: { ...vacio, finca_id: fincas[0].id }, error: null };
  if (zonas.length > 1) {
    const fincasZ = new Set(zonas.map((z) => z.finca_id));
    return { sitio: { ...vacio, finca_id: fincasZ.size === 1 ? zonas[0].finca_id : null, parcela: texto }, error: null };
  }
  return { sitio: { ...vacio, parcela: texto }, error: null };
}

/**
 * Pone la variedad como ya está escrita en la app («navelinas» → «Navelina»,
 * «valencia» → «Valencia Delta» si es la única que empieza así).
 */
export async function nombreVariedad(supabase: SupabaseClient, texto: string) {
  const t = texto.trim();
  const [c, r] = await Promise.all([
    supabase.from("cosecha").select("variedad").eq("anulado", false).limit(2000),
    supabase.from("cosecha_albaranes_reparto").select("variedad").eq("anulado", false).limit(2000),
  ]);
  const conocidas = [...new Set([...(c.data ?? []), ...(r.data ?? [])].map((f) => String(f.variedad)))];
  const k = claveVariedad(t);
  const igual = conocidas.find((v) => claveVariedad(v) === k);
  if (igual) return igual;
  const empiezan = conocidas.filter((v) => claveVariedad(v).startsWith(`${k} `));
  return empiezan.length === 1 ? empiezan[0] : t.charAt(0).toUpperCase() + t.slice(1);
}

/** Resuelve las líneas de un reparto y comprueba que suman los kilos del albarán. */
export async function prepararReparto(
  supabase: SupabaseClient,
  lineas: LineaRepartoEntrada[],
  kgAlbaran: number,
  variedadPorDefecto: string | null,
): Promise<{ lineas: LineaRepartoLista[]; error: string | null }> {
  const listas: LineaRepartoLista[] = [];
  for (const l of lineas) {
    const variedad = l.variedad?.trim() || variedadPorDefecto;
    if (!variedad) return { lineas: [], error: `Falta la variedad de la línea de ${l.lugar ?? "sin parcela"} (${l.kg} kg).` };
    if (!Number.isFinite(l.kg) || l.kg < 0) return { lineas: [], error: "Los kilos del reparto tienen que ser números positivos." };
    const { sitio, error } = l.sitio ? { sitio: l.sitio, error: null } : await resolverSitio(supabase, l.lugar);
    if (error) return { lineas: [], error };
    listas.push({ ...sitio, variedad: await nombreVariedad(supabase, variedad), kg: Math.round(l.kg * 100) / 100 });
  }
  const suma = listas.reduce((s, l) => s + l.kg, 0);
  if (Math.abs(suma - kgAlbaran) > 0.5)
    return {
      lineas: [],
      error: `El reparto suma ${suma.toLocaleString("es-ES")} kg y el albarán tiene ${kgAlbaran.toLocaleString("es-ES")} kg: tienen que cuadrar.`,
    };
  return { lineas: listas, error: null };
}

export type AlbaranEncontrado = {
  id: string;
  numero: string;
  fecha: string;
  campana: string;
  kg: number;
  variedad: string | null;
  comprador: string | null;
};

/** Albaranes vigentes con ese número (y esa fecha, si se da). */
export async function buscarAlbaranes(supabase: SupabaseClient, numero: string, fecha?: string | null) {
  let q = supabase
    .from("cosecha_albaranes")
    .select("id, numero, fecha, campana, kg, variedad, comprador")
    .eq("anulado", false)
    .order("fecha", { ascending: false })
    .limit(500);
  if (fecha) q = q.eq("fecha", fecha);
  const { data, error } = await q;
  if (error) return { albaranes: [] as AlbaranEncontrado[], error: error.message };
  const k = claveNumero(numero);
  return {
    albaranes: ((data ?? []) as AlbaranEncontrado[]).filter((a) => claveNumero(a.numero) === k).map((a) => ({ ...a, kg: Number(a.kg) })),
    error: null as string | null,
  };
}

export type NuevoAlbaran = {
  numero: string;
  fecha: string;
  kg: number;
  variedad?: string | null;
  comprador?: string | null;
  notas?: string | null;
  reparto?: LineaRepartoEntrada[] | null;
  origen: "app" | "conector" | "import";
  /** apuntarlo aunque haya otro con el mismo número esta campaña (otra fecha) */
  aunqueSeRepita?: boolean;
};

export type ResultadoAlbaran =
  | { ok: true; id: string; campana: string; repartido: boolean; variedad: string | null; reparto: LineaRepartoLista[] }
  | { ok: false; error: string; yaApuntado?: AlbaranEncontrado };

/** Apunta un albarán (y su reparto, si viene). No lo duplica: si ya está, lo dice. */
export async function guardarAlbaran(supabase: SupabaseClient, a: NuevoAlbaran): Promise<ResultadoAlbaran> {
  const numero = a.numero.trim();
  if (!numero) return { ok: false, error: "Falta el número de albarán." };
  if (!(a.kg > 0)) return { ok: false, error: "Los kilos tienen que ser más de 0." };
  const campana = campanaDeFecha(a.fecha);

  const { albaranes, error: errorBusca } = await buscarAlbaranes(supabase, numero);
  if (errorBusca) return { ok: false, error: `No se pudo comprobar si ya estaba: ${errorBusca}` };
  const mismo = albaranes.find((x) => x.fecha === a.fecha);
  if (mismo)
    return {
      ok: false,
      error: `El albarán ${mismo.numero} del ${mismo.fecha} ya está apuntado (${mismo.kg.toLocaleString("es-ES")} kg). No se ha vuelto a guardar.`,
      yaApuntado: mismo,
    };
  const otro = albaranes.find((x) => x.campana === campana);
  if (otro && !a.aunqueSeRepita)
    return {
      ok: false,
      error: `Ya hay un albarán ${otro.numero} esta campaña, del ${otro.fecha} (${otro.kg.toLocaleString("es-ES")} kg). Si es otro distinto, confírmalo y se apunta.`,
      yaApuntado: otro,
    };

  const variedad = a.variedad?.trim() ? await nombreVariedad(supabase, a.variedad) : null;
  let reparto: LineaRepartoLista[] = [];
  if (a.reparto?.length) {
    const r = await prepararReparto(supabase, a.reparto, a.kg, variedad);
    if (r.error) return { ok: false, error: r.error };
    reparto = r.lineas;
  }

  const { data, error } = await supabase
    .from("cosecha_albaranes")
    .insert({
      numero,
      fecha: a.fecha,
      kg: Math.round(a.kg * 100) / 100,
      variedad: variedad ?? (reparto.length && new Set(reparto.map((l) => l.variedad)).size === 1 ? reparto[0].variedad : null),
      comprador: a.comprador?.trim() || null,
      notas: a.notas?.trim() || null,
      origen: a.origen,
    })
    .select("id")
    .single();
  if (error || !data) {
    if (error?.code === "23505") return { ok: false, error: `El albarán ${numero} del ${a.fecha} ya está apuntado.` };
    return { ok: false, error: `No se pudo guardar: ${error?.message ?? "sin respuesta"}` };
  }
  if (reparto.length) {
    const { error: e2 } = await supabase.from("cosecha_albaranes_reparto").insert(reparto.map((l) => ({ ...l, albaran_id: data.id })));
    if (e2) return { ok: false, error: `El albarán se ha guardado, pero el reparto no: ${e2.message}. Repártelo otra vez.` };
  }
  return { ok: true, id: data.id, campana, repartido: reparto.length > 0, variedad, reparto };
}

/** Cambia el reparto de un albarán: el anterior queda anulado y entra el nuevo. */
export async function repartirAlbaran(
  supabase: SupabaseClient,
  albaran: AlbaranEncontrado,
  lineas: LineaRepartoEntrada[],
  variedadPorDefecto?: string | null,
) {
  const r = await prepararReparto(supabase, lineas, albaran.kg, variedadPorDefecto?.trim() || albaran.variedad);
  if (r.error) return { ok: false as const, error: r.error };
  const { error: e1 } = await supabase
    .from("cosecha_albaranes_reparto")
    .update({ anulado: true })
    .eq("albaran_id", albaran.id)
    .eq("anulado", false);
  if (e1) return { ok: false as const, error: `No se pudo cambiar el reparto: ${e1.message}` };
  const { error: e2 } = await supabase.from("cosecha_albaranes_reparto").insert(r.lineas.map((l) => ({ ...l, albaran_id: albaran.id })));
  if (e2) return { ok: false as const, error: `No se pudo guardar el reparto: ${e2.message}` };
  const variedades = new Set(r.lineas.map((l) => l.variedad));
  if (variedades.size === 1 && !albaran.variedad)
    await supabase.from("cosecha_albaranes").update({ variedad: r.lineas[0].variedad }).eq("id", albaran.id);
  return { ok: true as const, lineas: r.lineas };
}

/** Anula un albarán mal apuntado (deja de contar; no se borra). */
export async function anularAlbaran(supabase: SupabaseClient, id: string, motivo?: string | null) {
  const cambios: Record<string, unknown> = { anulado: true };
  if (motivo?.trim()) {
    const { data } = await supabase.from("cosecha_albaranes").select("notas").eq("id", id).maybeSingle();
    cambios.notas = [data?.notas, `ANULADO: ${motivo.trim()}`].filter(Boolean).join(" · ");
  }
  const { error } = await supabase.from("cosecha_albaranes").update(cambios).eq("id", id);
  return { ok: !error, error: error?.message ?? null };
}
