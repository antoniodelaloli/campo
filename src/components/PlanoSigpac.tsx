import { Cartel, Escala, Norte } from "@/components/PlanoFinca";
import { formatoNumero } from "@/lib/texto";

/*
 * Plano de una finca dibujado con sus recintos SIGPAC (versión sencilla, otras fincas):
 * mismo estilo pixel que el plano de Campo, pero sin calcar a mano. Cada recinto se
 * rellena con árboles según la variedad que más ocupa y lleva el cartel de las zonas
 * que tiene dentro (zonas.recinto_sigpac contiene su código). Si un recinto tiene
 * varias parcelas, no se dibuja cómo se reparten: solo se nombran.
 * Sin estado ni efectos: sirve en servidor.
 */

type Posicion = [number, number];

export type RecintoPlano = {
  codigo: string;
  superficie_ha: number | null;
  geojson: { type: "Polygon"; coordinates: Posicion[][] } | { type: "MultiPolygon"; coordinates: Posicion[][][] };
};

export type ZonaPlano = {
  id: string;
  nombre: string;
  alias: string[] | null;
  especie: string | null;
  variedad: string | null;
  edad_aprox_anios: number | null;
  n_arboles: number | null;
  superficie_ha: number | null;
  recinto_sigpac: string | null;
};

export type FincaPlano = {
  finca_id: string;
  nombre: string;
  recintos: RecintoPlano[];
  zonas: ZonaPlano[];
};

/** Metros por unidad de dibujo (como Campo: los árboles del patrón salen del mismo tamaño). */
const MPU = 2;
const MARGEN = 30;
const M_LAT_GRADO = 111132;

function anillos(g: RecintoPlano["geojson"]): Posicion[][] {
  return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
}

/** Patrón de árboles según especie, variedad y edad. */
function patron(zonas: ZonaPlano[]) {
  if (zonas.length === 0) return "hv-arbol";
  // la que más superficie ocupa en el recinto
  const z = [...zonas].sort((a, b) => Number(b.superficie_ha ?? 0) - Number(a.superficie_ha ?? 0))[0];
  const esp = (z.especie ?? "").toLowerCase();
  if (esp.includes("pomelo")) return "hv-pomelo";
  if (esp.includes("limon")) return "u-limonero";
  if (esp.includes("mandarin")) return "u-mandarino";
  if (esp.includes("naranj")) return "hv-naranjo";
  return "hv-arbol";
}

/** ¿El código del recinto aparece en el texto de la zona? («41-18-7-13-2 y 41-5-4-144-1») */
function zonaEnRecinto(z: ZonaPlano, codigo: string) {
  return (z.recinto_sigpac ?? "").split(/[^0-9-]+/).includes(codigo);
}

/** «MJ-S05» → «S5» */
function sectoresDe(zonas: ZonaPlano[]) {
  const s = zonas.flatMap((z) => (z.alias ?? []).map((a) => a.match(/^[A-Z]{2}-S0*(\d+)$/)?.[1]).filter(Boolean));
  return [...new Set(s)].sort((a, b) => Number(a) - Number(b)).map((n) => `S${n}`);
}

/** Nombres para el cartel: «Haza Paco alta» + «Haza Paco baja» → «Haza Paco (alta y baja)». */
function nombresCartel(zonas: ZonaPlano[]) {
  const grupos = new Map<string, string[]>();
  for (const z of zonas) {
    const partes = z.nombre.split(" ");
    const ultima = partes.length > 1 ? partes[partes.length - 1].toLowerCase() : "";
    const base = ["alta", "baja", "norte", "sur", "este", "oeste", "vieja", "nueva"].includes(ultima)
      ? partes.slice(0, -1).join(" ")
      : z.nombre;
    grupos.set(base, [...(grupos.get(base) ?? []), base === z.nombre ? "" : ultima]);
  }
  return [...grupos.entries()].map(([base, partes]) => {
    const p = partes.filter(Boolean);
    return p.length ? `${base} (${p.join(" y ")})` : base;
  });
}

/** Punto dentro del polígono lo más lejos posible de sus bordes (para el cartel). */
function puntoInterior(poligonos: { x: number; y: number }[][]) {
  const todos = poligonos.flat();
  const minX = Math.min(...todos.map((p) => p.x)), maxX = Math.max(...todos.map((p) => p.x));
  const minY = Math.min(...todos.map((p) => p.y)), maxY = Math.max(...todos.map((p) => p.y));
  const dentro = (x: number, y: number) => {
    let c = false;
    for (const pol of poligonos) {
      for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
        const a = pol[i], b = pol[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
      }
    }
    return c;
  };
  const distBorde = (x: number, y: number) => {
    let d = Infinity;
    for (const pol of poligonos) {
      for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
        const a = pol[j], b = pol[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        d = Math.min(d, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)));
      }
    }
    return d;
  };
  let mejor = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, d: -1 };
  const N = 24;
  for (let i = 0; i <= N; i++) {
    for (let k = 0; k <= N; k++) {
      const x = minX + ((maxX - minX) * i) / N, y = minY + ((maxY - minY) * k) / N;
      if (!dentro(x, y)) continue;
      const d = distBorde(x, y);
      if (d > mejor.d) mejor = { x, y, d };
    }
  }
  return mejor;
}

function PatronesSigpac() {
  return (
    <defs>
      <pattern id="hv-naranjo" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="5" y="4" width="18" height="14" fill="#2f7232" />
        <rect x="7" y="2" width="14" height="2" fill="#2f7232" />
        <rect x="7" y="18" width="14" height="2" fill="#2f7232" />
        <rect x="8" y="5" width="12" height="9" fill="#43983f" />
        <rect x="9" y="7" width="3" height="3" fill="#f28a1c" />
        <rect x="16" y="9" width="3" height="3" fill="#f28a1c" />
        <rect x="12" y="13" width="3" height="3" fill="#f28a1c" />
        <rect x="12" y="20" width="4" height="3" fill="#5e3b1c" />
      </pattern>
      <pattern id="hv-pomelo" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="4" y="3" width="20" height="15" fill="#33783a" />
        <rect x="6" y="1" width="16" height="2" fill="#33783a" />
        <rect x="6" y="18" width="16" height="2" fill="#33783a" />
        <rect x="7" y="5" width="14" height="9" fill="#4c9f48" />
        <rect x="8" y="6" width="4" height="4" fill="#f3b25b" />
        <rect x="16" y="9" width="4" height="4" fill="#f3b25b" />
        <rect x="9" y="7" width="1" height="1" fill="#e8706a" />
        <rect x="17" y="10" width="1" height="1" fill="#e8706a" />
        <rect x="12" y="20" width="4" height="3" fill="#5e3b1c" />
      </pattern>
      <pattern id="hv-planton" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="10" y="9" width="8" height="7" fill="#43983f" />
        <rect x="11" y="8" width="6" height="1" fill="#43983f" />
        <rect x="12" y="10" width="4" height="3" fill="#62b25a" />
        <rect x="13" y="16" width="2" height="4" fill="#5e3b1c" />
      </pattern>
      <pattern id="hv-arbol" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="5" y="4" width="18" height="14" fill="#3d7a3a" />
        <rect x="8" y="5" width="12" height="9" fill="#5a9a50" />
        <rect x="12" y="20" width="4" height="3" fill="#5e3b1c" />
      </pattern>
      {/* los de Campo, por si hay limoneros o mandarinos */}
      <pattern id="u-limonero" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="5" y="4" width="18" height="14" fill="#2f7a34" />
        <rect x="8" y="5" width="12" height="9" fill="#46a047" />
        <rect x="10" y="7" width="2" height="2" fill="#f6d743" />
        <rect x="16" y="10" width="2" height="2" fill="#f6d743" />
        <rect x="12" y="20" width="4" height="3" fill="#5e3b1c" />
      </pattern>
      <pattern id="u-mandarino" width="28" height="24" patternUnits="userSpaceOnUse">
        <rect width="28" height="24" fill="#b98c5a" />
        <rect x="5" y="4" width="18" height="14" fill="#37803a" />
        <rect x="8" y="5" width="12" height="9" fill="#4fa54a" />
        <rect x="10" y="7" width="3" height="3" fill="#ef8a22" />
        <rect x="16" y="10" width="3" height="3" fill="#ef8a22" />
        <rect x="12" y="20" width="4" height="3" fill="#5e3b1c" />
      </pattern>
    </defs>
  );
}

export function PlanoSigpac({ finca }: { finca: FincaPlano }) {
  if (finca.recintos.length === 0) return null;

  // Proyección local: metros desde la esquina noroeste, en unidades de dibujo
  const puntos = finca.recintos.flatMap((r) => anillos(r.geojson).flat());
  const lon0 = Math.min(...puntos.map((p) => p[0]));
  const lat0 = Math.max(...puntos.map((p) => p[1]));
  const latMedia = (Math.min(...puntos.map((p) => p[1])) + lat0) / 2;
  const mLon = Math.cos((latMedia * Math.PI) / 180) * 111320;
  const aXY = ([lon, lat]: Posicion) => ({ x: ((lon - lon0) * mLon) / MPU, y: ((lat0 - lat) * M_LAT_GRADO) / MPU });

  const recintos = finca.recintos.map((r) => {
    const polis = anillos(r.geojson).map((anillo) => anillo.map(aXY));
    return { ...r, polis, zonas: finca.zonas.filter((z) => zonaEnRecinto(z, r.codigo)) };
  });

  // Cada zona se nombra una vez: en el recinto más grande de los suyos
  const recintoDeZona = new Map<string, string>();
  for (const z of finca.zonas) {
    const suyos = recintos.filter((r) => r.zonas.some((x) => x.id === z.id));
    suyos.sort((a, b) => Number(b.superficie_ha ?? 0) - Number(a.superficie_ha ?? 0));
    if (suyos[0]) recintoDeZona.set(z.id, suyos[0].codigo);
  }

  const todos = recintos.flatMap((r) => r.polis.flat());
  const ancho = Math.max(...todos.map((p) => p.x));
  const alto = Math.max(...todos.map((p) => p.y));
  const vb = { x: -MARGEN, y: -MARGEN, w: ancho + MARGEN * 2, h: alto + MARGEN * 2 + 30 };
  const sinSituar = finca.zonas.filter((z) => !recintoDeZona.has(z.id));
  const esSector = (z: ZonaPlano) => /^sector \d+$/i.test(z.nombre.trim());
  const sectoresSueltos = sinSituar.filter(esSector).map((z) => z.nombre.replace(/\D+/g, ""));
  const otrasSueltas = sinSituar.filter((z) => !esSector(z)).map((z) => z.nombre);

  return (
    <figure className="flex flex-col gap-1.5">
      <svg
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className="pixel mx-auto block max-h-[60vh] w-full rounded-sm border-2 border-[#3b2a1a]"
        role="img"
        aria-label={`Plano de ${finca.nombre} con sus recintos SIGPAC`}
        style={{ fontFamily: "var(--font-pixel)" }}
      >
        <PatronesSigpac />
        <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="#86bd5b" />

        {/* recintos: camino de tierra alrededor y árboles dentro */}
        {recintos.map((r) => {
          // plantones (4 años o menos): árboles pequeños
          const plantones = r.zonas.length > 0 && r.zonas.every((z) => z.edad_aprox_anios != null && z.edad_aprox_anios <= 4);
          const relleno = plantones ? "hv-planton" : patron(r.zonas);
          const d = r.polis.map((p) => "M" + p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join("L") + "Z").join(" ");
          const titulo = [
            `Recinto SIGPAC ${r.codigo}${r.superficie_ha != null ? ` · ${formatoNumero(Number(r.superficie_ha), 2)} ha` : ""}`,
            ...r.zonas.map(
              (z) =>
                `${z.nombre}: ${[z.variedad, z.n_arboles != null ? `${formatoNumero(z.n_arboles)} árboles` : null].filter(Boolean).join(", ")}`,
            ),
          ].join("\n");
          return (
            <g key={r.codigo}>
              <title>{titulo}</title>
              <path d={d} fill="#d9bf8a" stroke="#d9bf8a" strokeWidth={9} strokeLinejoin="round" />
              <path d={d} fill={`url(#${relleno})`} stroke="#5e3b1c" strokeWidth={2} strokeLinejoin="round" />
              <path d={d} fill="none" stroke="#fff4d6" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="6 5" />
            </g>
          );
        })}

        {/* carteles */}
        {recintos.map((r) => {
          const suyas = r.zonas.filter((z) => recintoDeZona.get(z.id) === r.codigo);
          if (suyas.length === 0) return null;
          const p = puntoInterior(r.polis);
          const nombres = nombresCartel(suyas);
          const sectores = sectoresDe(suyas);
          const y0 = p.y - ((nombres.length - 1) * 26) / 2;
          return (
            <g key={`c-${r.codigo}`} pointerEvents="none">
              {nombres.map((n, i) => (
                <Cartel key={n} x={p.x} y={y0 + i * 26} texto={n} />
              ))}
              {sectores.length > 0 && (
                <text
                  x={p.x}
                  y={y0 + (nombres.length - 1) * 26 + 20}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={700}
                  fill="#fff4d6"
                  stroke="#3b2a1a"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {sectores.join(" · ")}
                </text>
              )}
            </g>
          );
        })}

        <Escala x={vb.x + 16} y={vb.y + vb.h - 16} mpu={MPU} />
        <Norte x={vb.x + 26} y={vb.y + 26} />
      </svg>
      <figcaption className="text-xs text-tinta-suave">
        Contornos de SIGPAC. Donde un recinto tiene varias parcelas solo se nombran: no está dibujado cómo se reparten.
        {sectoresSueltos.length > 0 && ` Sectores de riego que aún no se sabe qué parcela riegan: ${sectoresSueltos.join(", ")}.`}
        {otrasSueltas.length > 0 && ` Sin situar: ${otrasSueltas.join(", ")}.`}
      </figcaption>
    </figure>
  );
}
