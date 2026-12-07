"use client";

import { startTransition, useActionState, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CAJON_ALBUM, MAX_FOTOS_POST, semanaDe } from "@/lib/album";
import { guardarPost, type EstadoFormAlbum } from "./actions";

const inicial: EstadoFormAlbum = { ok: false, mensaje: null };

type OpcionZona = { id: string; nombre: string; finca_id: string; finca: string };
type Opcion = { id: string; nombre: string };

const LADO_GRANDE = 1600;
const LADO_MINI = 480;

/** Reduce la foto en el propio móvil: una grande para verla y una pequeña para la cuadrícula. */
async function reducir(archivo: File) {
  try {
    const bmp = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    const hacer = async (lado: number, calidad: number) => {
      const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k));
      const h = Math.max(1, Math.round(bmp.height * k));
      const lienzo = document.createElement("canvas");
      lienzo.width = w;
      lienzo.height = h;
      lienzo.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/jpeg", calidad));
      return blob ? { blob, w, h } : null;
    };
    const grande = await hacer(LADO_GRANDE, 0.82);
    const mini = await hacer(LADO_MINI, 0.75);
    bmp.close();
    return grande ? { grande, mini } : null;
  } catch {
    // El navegador no sabe abrirla (p. ej. HEIC en un ordenador): se sube tal cual.
    return null;
  }
}

function extension(archivo: File) {
  const porTipo: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
  };
  return porTipo[archivo.type] ?? (archivo.name.split(".").pop()?.toLowerCase().replace("jpeg", "jpg") || "jpg");
}

/** «Subir fotos»: una publicación con una o varias fotos, su fecha y un texto. */
export function SubirFotos({ hoy, fincas, zonas }: { hoy: string; fincas: Opcion[]; zonas: OpcionZona[] }) {
  const [estado, accion, pendiente] = useActionState(guardarPost, inicial);
  const [progreso, setProgreso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vistas, setVistas] = useState<string[]>([]);
  const [fecha, setFecha] = useState(hoy);
  const [zona, setZona] = useState("");
  const fincaDeZona = zonas.find((z) => z.id === zona)?.finca_id ?? "";

  function elegir(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    for (const u of vistas) URL.revokeObjectURL(u);
    const archivos = [...(e.target.files ?? [])];
    if (archivos.length > MAX_FOTOS_POST) setError(`Como mucho ${MAX_FOTOS_POST} fotos por publicación: se subirán las ${MAX_FOTOS_POST} primeras.`);
    setVistas(archivos.slice(0, MAX_FOTOS_POST).map((a) => URL.createObjectURL(a)));
  }

  // Primero se suben las fotos (directas desde el navegador al cajón «album»)
  // y luego se guarda la publicación con sus rutas.
  async function enviar(fd: FormData) {
    setError(null);
    const archivos = fd
      .getAll("archivos")
      .filter((a): a is File => a instanceof File && a.size > 0)
      .slice(0, MAX_FOTOS_POST);
    fd.delete("archivos");
    if (archivos.length === 0) {
      setError("Elige al menos una foto.");
      return;
    }
    const anio = String(fd.get("fecha") || hoy).slice(0, 4);
    const almacen = createClient().storage.from(CAJON_ALBUM);
    const fotos: { ruta: string; ruta_mini: string | null; ancho: number | null; alto: number | null }[] = [];
    try {
      for (const [i, archivo] of archivos.entries()) {
        setProgreso(`Subiendo ${i + 1} de ${archivos.length}…`);
        const id = crypto.randomUUID();
        const r = await reducir(archivo);
        if (r) {
          const ruta = `${anio}/${id}.jpg`;
          const { error: e1 } = await almacen.upload(ruta, r.grande.blob, { contentType: "image/jpeg", upsert: false });
          if (e1) throw new Error(e1.message);
          let rutaMini: string | null = null;
          if (r.mini) {
            rutaMini = `${anio}/${id}-mini.jpg`;
            const { error: e2 } = await almacen.upload(rutaMini, r.mini.blob, { contentType: "image/jpeg", upsert: false });
            if (e2) rutaMini = null;
          }
          fotos.push({ ruta, ruta_mini: rutaMini, ancho: r.grande.w, alto: r.grande.h });
        } else {
          if (archivo.size > 15 * 1024 * 1024) throw new Error(`«${archivo.name}» pasa de 15 MB.`);
          const ruta = `${anio}/${id}.${extension(archivo)}`;
          const { error: e1 } = await almacen.upload(ruta, archivo, { contentType: archivo.type || undefined, upsert: false });
          if (e1) throw new Error(e1.message);
          fotos.push({ ruta, ruta_mini: null, ancho: null, alto: null });
        }
      }
    } catch (e) {
      setProgreso(null);
      setError(`No se pudo subir: ${e instanceof Error ? e.message : e}`);
      return;
    }
    setProgreso(null);
    fd.set("fotos", JSON.stringify(fotos));
    startTransition(() => accion(fd));
  }

  const ocupado = pendiente || progreso !== null;

  return (
    <form key={estado.guardadoEn ?? 0} action={enviar} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-bold">
        Fotos (hasta {MAX_FOTOS_POST})
        <input name="archivos" type="file" accept="image/*" multiple required onChange={elegir} className="campo" />
      </label>
      {vistas.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {vistas.map((u) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={u} src={u} alt="" className="aspect-square w-full border-2 border-tinta object-cover" />
          ))}
        </div>
      )}
      <label className="flex flex-col gap-1 text-sm font-bold">
        Texto
        <textarea name="texto" rows={2} maxLength={2000} placeholder="cuajado en Alcalá, mucha flor este año" className="campo" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-bold">
          Fecha · semana {semanaDe(fecha || hoy)}
          <input name="fecha" type="date" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Parcela (si quieres)
          <select name="zona" className="campo" value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Ninguna en concreto</option>
            {zonas.map((z) => (
              <option key={z.id} value={z.id}>
                {z.nombre} · {z.finca}
              </option>
            ))}
          </select>
        </label>
        {zona ? (
          <input type="hidden" name="finca" value={fincaDeZona} />
        ) : (
          fincas.length > 1 && (
            <label className="flex flex-col gap-1 text-sm font-bold">
              Finca
              <select name="finca" className="campo" defaultValue="">
                <option value="">Sin finca concreta</option>
                {fincas.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
              </select>
            </label>
          )
        )}
      </div>
      <button type="submit" className="boton self-start" disabled={ocupado}>
        {progreso ?? (pendiente ? "Guardando…" : "Subir al álbum")}
      </button>
      {(error || estado.mensaje) && (
        <p
          role={estado.ok && !error ? "status" : "alert"}
          className={`text-sm font-semibold ${estado.ok && !error ? "text-hoja-oscura" : "text-[#7d1a10]"}`}
        >
          {error ?? estado.mensaje}
        </p>
      )}
    </form>
  );
}
