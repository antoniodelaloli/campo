// Campo tiene dos versiones con el mismo código:
//   · «completa»: las fincas de la familia (Valladolises, Corvera, Lobosillo), con
//     mapa dibujado, agua, tratamientos, cosecha y cuentas.
//   · «sencilla»: para otra finca, con lo básico: tareas, fechas clave, diario,
//     ideas, avisos, el tiempo para fumigar, su cosecha (ventas por campaña,
//     variedad y parcela) y un álbum de fotos por semanas. Va con su propio Supabase.
//
// Se elige en Vercel con variables de entorno (se leen al compilar):
//   NEXT_PUBLIC_EDICION=sencilla        → versión sencilla (si no está, completa)
//   NEXT_PUBLIC_NOMBRE_APP=El Olivar    → nombre que sale arriba (por defecto «Campo»)
//   FINCAS_TIEMPO=Mi finca:37.81,-1.14  → puntos para el tiempo (solo servidor).
//                                         Varios, separados por «;».
//   NEXT_PUBLIC_AVISO_HORA=9            → hora (de España) del aviso de la mañana.
//                                         Por defecto, 7:50. Con otra hora, a en punto.
// Sirve en servidor y en cliente.

export const SENCILLA = process.env.NEXT_PUBLIC_EDICION === "sencilla";

export const NOMBRE_APP = process.env.NEXT_PUBLIC_NOMBRE_APP?.trim() || "Campo";

/** Secciones que solo existen en la versión completa. */
export const RUTAS_SOLO_COMPLETA = ["/agua", "/tratamientos", "/cosecha", "/cuentas", "/fincas", "/atajos"];

/** Páginas sueltas de esas secciones que la sencilla sí tiene, a su manera (sin sus subpáginas). */
export const RUTAS_EXACTAS_SENCILLA = ["/cosecha"];

/** Secciones que solo existen en la versión sencilla (sus tablas no están en el Supabase de Campo). */
export const RUTAS_SOLO_SENCILLA = ["/album"];

/** ¿Se puede abrir esta ruta en esta versión? */
export function rutaDisponible(ruta: string) {
  if (!SENCILLA) return !RUTAS_SOLO_SENCILLA.some((r) => ruta === r || ruta.startsWith(`${r}/`));
  if (RUTAS_EXACTAS_SENCILLA.includes(ruta.replace(/\/$/, ""))) return true;
  return !RUTAS_SOLO_COMPLETA.some((r) => ruta === r || ruta.startsWith(`${r}/`));
}

/** Texto de ejemplo: el de las fincas de la familia o uno neutro para otra finca. */
export function ejemplo(completa: string, sencilla: string) {
  return SENCILLA ? sencilla : completa;
}

export type PuntoTiempoFinca = { nombre: string; lat: number; lon: number };

/**
 * Puntos para la previsión del tiempo en la versión sencilla, desde FINCAS_TIEMPO
 * («Nombre:lat,lon;Otro:lat,lon»). Lo que no se entienda se ignora.
 */
export function puntosTiempoSencilla(texto = process.env.FINCAS_TIEMPO ?? ""): PuntoTiempoFinca[] {
  return texto
    .split(";")
    .map((trozo) => {
      const [nombre, coords] = trozo.split(":");
      const [lat, lon] = (coords ?? "").split(",").map((n) => Number(n.trim()));
      if (!nombre?.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { nombre: nombre.trim(), lat, lon };
    })
    .filter((p): p is PuntoTiempoFinca => p !== null);
}

/**
 * Hora (en España) del aviso de la mañana. Campo: 7:50 (por defecto). Otra finca
 * puede elegir otra con NEXT_PUBLIC_AVISO_HORA (de 6 a 10, a en punto). El cron
 * de vercel.json pasa a esas horas y la ruta solo envía si coincide.
 */
export const AVISO_HORA = (() => {
  const h = Number(process.env.NEXT_PUBLIC_AVISO_HORA);
  return Number.isInteger(h) && h >= 6 && h <= 10 ? h : 7;
})();

/** «7:50» o «9:00»: para los textos de la app. */
export const AVISO_TEXTO = AVISO_HORA === 7 ? "7:50" : `${AVISO_HORA}:00`;
