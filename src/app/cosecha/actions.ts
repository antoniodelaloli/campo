"use server";

import { refresh } from "next/cache";
import { contextoEscritura } from "@/lib/sesion";
import { esFechaISO } from "@/lib/texto";
import { SENCILLA } from "@/lib/edicion";

export type EstadoFormCosecha = {
  ok: boolean;
  mensaje: string | null;
  /** cambia en cada guardado correcto para que el formulario se vacíe */
  guardadoEn?: number;
};

/** «1.234,5» o «1234.5» → 1234.5; vacío → null; otra cosa → NaN. */
function numero(v: FormDataEntryValue | null) {
  const t = String(v ?? "").trim().replace(/\s|€|kg/gi, "");
  if (!t) return null;
  const limpio = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return Number(limpio);
}

// Apuntar una venta de cosecha (versión sencilla). Importes sin IVA. Nada se borra.
export async function apuntarCosecha(_prev: EstadoFormCosecha, formData: FormData): Promise<EstadoFormCosecha> {
  if (!SENCILLA) return { ok: false, mensaje: "Esto es de la versión sencilla." };
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return { ok: false, mensaje: "Tu usuario solo puede consultar." };

  const campana = String(formData.get("campana") ?? "").trim();
  const variedad = String(formData.get("variedad") ?? "").trim();
  const zonaId = String(formData.get("zona") ?? "");
  const fincaId = String(formData.get("finca") ?? "");
  const parcela = String(formData.get("parcela") ?? "").trim();
  const nivel = formData.get("desglose") === "si" ? "parcela" : "variedad";
  const kg = numero(formData.get("kg"));
  const importe = numero(formData.get("importe"));
  const cobrado = numero(formData.get("cobrado"));
  const superficie = numero(formData.get("superficie"));
  const comprador = String(formData.get("comprador") ?? "").trim();
  const desde = String(formData.get("desde") ?? "");
  const hasta = String(formData.get("hasta") ?? "");
  const notas = String(formData.get("notas") ?? "").trim();

  if (!/^\d{4}\/\d{2}$/.test(campana)) return { ok: false, mensaje: "La campaña va así: 2025/26." };
  if (variedad.length < 2) return { ok: false, mensaje: "Pon la variedad." };
  if (kg == null || !Number.isFinite(kg) || kg < 0) return { ok: false, mensaje: "Pon los kilos (un número)." };
  for (const [n, v] of [
    ["El importe", importe],
    ["Lo cobrado", cobrado],
    ["La superficie", superficie],
  ] as const) {
    if (v != null && (!Number.isFinite(v) || v < 0)) return { ok: false, mensaje: `${n} tiene que ser un número.` };
  }
  if ((desde && !esFechaISO(desde)) || (hasta && !esFechaISO(hasta))) return { ok: false, mensaje: "Revisa las fechas." };
  if (desde && hasta && hasta < desde) return { ok: false, mensaje: "La fecha final va antes que la inicial." };
  if (nivel === "parcela" && !zonaId && !parcela && !fincaId)
    return { ok: false, mensaje: "Para el desglose por parcela, di de qué parcela es." };

  const { error } = await supabase.from("cosecha").insert({
    campana,
    nivel,
    variedad,
    zona_id: zonaId || null,
    finca_id: fincaId || null,
    parcela: parcela || null,
    superficie_ha: superficie,
    kg,
    importe_eur: importe,
    precio_eur_kg: importe != null && kg > 0 ? Math.round((importe / kg) * 1e6) / 1e6 : null,
    comprador: comprador || null,
    fecha_desde: desde || null,
    fecha_hasta: hasta || null,
    cobrado_eur: cobrado,
    notas: notas || null,
    origen: "app",
  });
  if (error) return { ok: false, mensaje: `No se pudo guardar: ${error.message}` };

  refresh();
  return { ok: true, mensaje: "Apuntado en la cosecha.", guardadoEn: Date.now() };
}

// Anular un apunte equivocado (no se borra: queda marcado y deja de contar).
export async function anularCosecha(formData: FormData) {
  if (!SENCILLA) return;
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await supabase.from("cosecha").update({ anulado: true }).eq("id", id);
  refresh();
}

// Apuntar lo cobrado de un apunte (lo que ha pagado el comprador hasta hoy).
export async function apuntarCobro(formData: FormData) {
  if (!SENCILLA) return;
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return;
  const id = String(formData.get("id") ?? "");
  const cobrado = numero(formData.get("cobrado"));
  if (!/^[0-9a-f-]{36}$/i.test(id) || cobrado == null || !Number.isFinite(cobrado) || cobrado < 0) return;
  await supabase.from("cosecha").update({ cobrado_eur: cobrado }).eq("id", id);
  refresh();
}
