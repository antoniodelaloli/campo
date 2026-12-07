"use server";

import { refresh } from "next/cache";
import { contextoEscritura } from "@/lib/sesion";
import { esFechaISO, hoyISO } from "@/lib/texto";
import { SENCILLA } from "@/lib/edicion";
import { MAX_FOTOS_POST } from "@/lib/album";

export type EstadoFormAlbum = {
  ok: boolean;
  mensaje: string | null;
  /** cambia en cada guardado correcto para que el formulario se vacíe */
  guardadoEn?: number;
};

type FotoSubida = { ruta: string; ruta_mini: string | null; ancho: number | null; alto: number | null };

const RUTA = /^\d{4}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$/;
const RUTA_MINI = /^\d{4}\/[0-9a-f-]{36}-mini\.jpg$/;

// Guardar una publicación del álbum. Las fotos ya se han subido desde el navegador
// al cajón «album»; aquí llegan sus rutas. Nada se borra.
export async function guardarPost(_prev: EstadoFormAlbum, formData: FormData): Promise<EstadoFormAlbum> {
  if (!SENCILLA) return { ok: false, mensaje: "El álbum es de la versión sencilla." };
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return { ok: false, mensaje: "Tu usuario solo puede consultar." };

  const fecha = String(formData.get("fecha") ?? "") || hoyISO();
  const texto = String(formData.get("texto") ?? "").trim();
  const zonaId = String(formData.get("zona") ?? "");
  const fincaId = String(formData.get("finca") ?? "");
  let fotos: FotoSubida[] = [];
  try {
    fotos = JSON.parse(String(formData.get("fotos") ?? "[]"));
  } catch {
    return { ok: false, mensaje: "No han llegado las fotos." };
  }

  if (!esFechaISO(fecha) || fecha > hoyISO()) return { ok: false, mensaje: "La fecha no puede ser de mañana en adelante." };
  if (texto.length > 2000) return { ok: false, mensaje: "El texto es demasiado largo." };
  if (!Array.isArray(fotos) || fotos.length === 0) return { ok: false, mensaje: "Elige al menos una foto." };
  if (fotos.length > MAX_FOTOS_POST) return { ok: false, mensaje: `Como mucho ${MAX_FOTOS_POST} fotos por publicación.` };
  for (const f of fotos) {
    if (typeof f?.ruta !== "string" || !RUTA.test(f.ruta)) return { ok: false, mensaje: "Alguna foto no se ha subido bien." };
    if (f.ruta_mini != null && !RUTA_MINI.test(String(f.ruta_mini))) return { ok: false, mensaje: "Alguna foto no se ha subido bien." };
  }

  const { data: post, error } = await supabase
    .from("album_posts")
    .insert({ fecha, texto: texto || null, zona_id: zonaId || null, finca_id: fincaId || null, origen: "app" })
    .select("id")
    .single();
  if (error || !post) return { ok: false, mensaje: `No se pudo guardar: ${error?.message ?? "sin respuesta"}` };

  const { error: errorFotos } = await supabase.from("album_fotos").insert(
    fotos.map((f, i) => ({
      post_id: post.id,
      orden: i,
      ruta: f.ruta,
      ruta_mini: f.ruta_mini ?? null,
      ancho: Number.isFinite(f.ancho) ? Math.round(Number(f.ancho)) : null,
      alto: Number.isFinite(f.alto) ? Math.round(Number(f.alto)) : null,
    })),
  );
  if (errorFotos) {
    // Sin fotos la publicación no sirve: se anula para que no salga vacía.
    await supabase.from("album_posts").update({ anulado: true }).eq("id", post.id);
    return { ok: false, mensaje: `No se pudieron guardar las fotos: ${errorFotos.message}` };
  }

  refresh();
  return { ok: true, mensaje: fotos.length === 1 ? "Foto guardada en el álbum." : `${fotos.length} fotos guardadas en el álbum.`, guardadoEn: Date.now() };
}

// Quitar una publicación del álbum (no se borra: queda anulada y deja de verse).
export async function anularPost(formData: FormData) {
  if (!SENCILLA) return;
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return;
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await supabase.from("album_posts").update({ anulado: true }).eq("id", id);
  refresh();
}

// Cambiar el texto de una publicación.
export async function cambiarTextoPost(formData: FormData) {
  if (!SENCILLA) return;
  const { supabase, puedeEditar } = await contextoEscritura();
  if (!puedeEditar) return;
  const id = String(formData.get("id") ?? "");
  const texto = String(formData.get("texto") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || texto.length > 2000) return;
  await supabase.from("album_posts").update({ texto: texto || null }).eq("id", id);
  refresh();
}
