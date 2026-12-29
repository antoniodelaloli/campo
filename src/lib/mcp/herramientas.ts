import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContextoAgente } from "@/lib/mcp/auth";
import {
  cargarContadores,
  cargarFincas,
  cargarHitos,
  cargarIncidenciasAbiertas,
  cargarTareasAbiertas,
  cargarTratamientos,
  lugarDeTarea,
  ultimaLectura,
  ultimoNivel,
  type Finca,
} from "@/lib/datos";
import { previsionFincas, puntosPrevision, RACHA_MAX_KMH, VIENTO_MAX_KMH } from "@/lib/alertas-tiempo";
import { datoDelDia } from "@/lib/dato-del-dia";
import { construirAgenda, cuentaAtras, NOMBRE_TIPO_HITO, TIPOS_HITO } from "@/lib/agenda";
import { esFechaISO, hoyISO, normalizar, sumarDias } from "@/lib/texto";
import { ejemplo, NOMBRE_APP, SENCILLA } from "@/lib/edicion";
import {
  campanaDeFecha,
  cargarCosecha,
  comparativa,
  listaCampanas,
  porParcela,
  porVariedad,
  totalesCampana,
  variacion,
  albaranesDeCampana,
} from "@/lib/cosecha-tabla";
import { anularAlbaran, buscarAlbaranes, guardarAlbaran, repartirAlbaran, resolverSitio } from "@/lib/albaranes-cosecha";

// Herramientas del conector de Campo para ChatGPT y Claude.
// Todas trabajan con el cliente de Supabase del usuario que inició sesión:
// RLS decide lo que puede ver y apuntar, igual que en la web.
// Lo que se apunta queda con origen = 'conector' y a su nombre.

const ORIGEN = "conector";

const INSTRUCCIONES_COMPLETA = `Campo es la app interna de las fincas de limoneros de la familia (Valladolises, Corvera y Lobosillo, en Murcia).
SOLO para las fincas: la familia tiene otro negocio (la confitería y cafeterías Maite y 1968, con su propio conector «Obrador»). Si habla de la confitería, las tiendas, el obrador o las ventas de los locales, NO uses estas herramientas ni guardes nada aquí. «Maite» puede ser la confitería o Maite, la hermana de Juan Carlos y socia de una finca: si no está claro, pregunta.
Cómo usar estas herramientas:
- Cuando Carlos dice «Antoñico» o «el programa de Antoñico» se refiere a esta app, Campo (la hace su sobrino Antonio).
- Habla en español, claro y breve: quien pregunta es agricultor, no informático. Usa los nombres de las fincas y zonas tal como los dice él.
- Para saber qué pasa hoy, empieza por «resumen_del_dia». Trae un «dato_del_dia» (una curiosidad o cifra de cómo va la campaña): díselo en una frase al saludar, sin abrumar.
- ANTES de apuntar nada (tareas, niveles, lecturas, fechas clave, incidencias, notas), repite en una frase lo que vas a guardar y espera a que diga que sí. Las únicas excepciones son las ideas y las respuestas al banco de preguntas (ver abajo).
- Si un sitio es ambiguo (por ejemplo «el sector 2», que existe en dos fincas), pregunta cuál, o usa «buscar_lugar».
- Las fechas van en formato AAAA-MM-DD y en hora de España. «Hoy» es la fecha que devuelve resumen_del_dia.
- No inventes datos: si algo no está en Campo, dilo («eso no está apuntado»).
- Nada se borra: si algo está mal, se marca como anulado o se corrige apuntándolo de nuevo.
- IDEAS: está atento a lo que cuenta aunque divague. Si suelta una idea, reflexión, duda, plan o algo aprendido sobre el campo que merezca la pena recordar (sin fecha ni trabajo concreto), guárdala tú con «apuntar_idea» SIN preguntar y con detectada=true; al final de tu respuesta dile en una línea «📝 Apuntado en la libreta de ideas: …». No guardes saludos, quejas sueltas ni cosas que ya estén apuntadas (si dudas, mira «buscar_ideas»). Si es una tarea o una fecha, eso sí pregúntalo antes. Solo lo del campo: nada personal ni familiar.
- BANCO DE PREGUNTAS: si está contestando las preguntas de Antonio (códigos como LOB-01, AGU-03, NUM-02), antes de empezar mira «preguntas_contestadas» para no repetir las que ya contestó. Hazlas de una en una y, en cuanto conteste cada una, guárdala con «guardar_respuesta» SIN pedir permiso (con el código, la pregunta y lo que dijo completo) y di solo «✅ Guardada» antes de pasar a la siguiente. Si dice «no lo sé», guárdala igual con seguridad «no_sabe». Si corrige una anterior, guarda otra respuesta con el mismo código. Ya no hace falta hacer un acta ni mandarla por WhatsApp.
- DIARIO: lo que ya ha pasado («hoy ha venido Diego», «se ha terminado de fumigar») se apunta con «nota_diario». Para ver lo apuntado o comprobar que algo se guardó, usa «ver_diario»; no digas que algo está guardado sin haberlo comprobado.
- INCIDENCIAS (fugas, goteros rotos, averías, plagas, árboles a revisar): apúntalas con «apuntar_incidencia». Si está junto al sitio, dile una vez que con «Oye Siri, cuaderno» queda apuntada con la ubicación exacta.
- Si preguntan qué día se puede fumigar, si hace viento o si va a granizar, usa «tiempo_para_fumigar». Con viento no se fumiga: el caldo se lo lleva el aire. Si van a apuntar un tratamiento para un día con viento, avísalo antes de guardarlo.`;

// Versión sencilla (otra finca): lo básico y sin nombres de la familia.
const INSTRUCCIONES_SENCILLA = `${NOMBRE_APP} es la app de la finca de quien te habla: su diario de campo, sus tareas, sus fechas clave, sus ideas y sus avisos.
Cómo usar estas herramientas:
- Cuando hable de «la app», «el programa» o «${NOMBRE_APP}», se refiere a esto.
- Habla en español, claro y breve: quien pregunta es agricultor, no informático. Usa los nombres de la finca y de sus zonas tal como los dice él.
- Para saber qué pasa hoy, empieza por «resumen_del_dia».
- ANTES de apuntar nada (tareas, fechas clave, avisos, notas del diario), repite en una frase lo que vas a guardar y espera a que diga que sí. Las únicas excepciones son las ideas y las respuestas a las preguntas para completar la finca (ver abajo).
- Si no sabes a qué sitio se refiere, usa «buscar_lugar» o pregunta.
- Las fechas van en formato AAAA-MM-DD y en hora de España. «Hoy» es la fecha que devuelve resumen_del_dia.
- No inventes datos: si algo no está en ${NOMBRE_APP}, dilo («eso no está apuntado»).
- Nada se borra: si algo está mal, se marca como anulado o se corrige apuntándolo de nuevo.
- RECORDATORIOS («recuérdame…»): si es algo importante del año (recoger, tratar, un plazo, pagar), apúntalo como fecha clave; si es del día a día, como tarea con la fecha de ese día. La app se lo recuerda en el móvil esa mañana.
- DIARIO: lo que ya ha pasado («hoy ha venido el técnico», «se ha terminado de podar») se apunta con «nota_diario». Para ver lo apuntado o comprobar que algo se guardó, usa «ver_diario»; no digas que algo está guardado sin haberlo comprobado.
- AVISOS (fugas, averías, plagas, árboles a revisar): apúntalos con «apuntar_incidencia».
- IDEAS: está atento a lo que cuenta aunque divague. Si suelta una idea, reflexión, duda, plan o algo aprendido sobre la finca que merezca la pena recordar (sin fecha ni trabajo concreto), guárdala tú con «apuntar_idea» SIN preguntar y con detectada=true; al final de tu respuesta dile en una línea «📝 Apuntado en la libreta de ideas: …». No guardes saludos, quejas sueltas ni cosas que ya estén apuntadas (si dudas, mira «buscar_ideas»). Si es una tarea o una fecha, eso sí pregúntalo antes. Solo lo de la finca: nada personal ni familiar.
- PREGUNTAS PARA COMPLETAR LA FINCA (códigos como FIN-01, RIE-02): antes de empezar mira «preguntas_contestadas» para no repetir. Hazlas de una en una y, en cuanto conteste cada una, guárdala con «guardar_respuesta» SIN pedir permiso y di solo «✅ Guardada». Si dice «no lo sé», guárdala igual con seguridad «no_sabe».
- Si pregunta qué día se puede fumigar o tratar, si hace viento o si va a granizar, usa «tiempo_para_fumigar». Con viento no se fumiga: el caldo se lo lleva el aire.
- COSECHA / PRODUCCIÓN (kilos, precios, lo facturado, compradores, cobros, kg/ha, kg/árbol, «¿cuánto llevo de navelinas?», comparar campañas): usa «cosecha». Para ver los camiones de una campaña, «albaranes».
- ALBARANES (cada camión que sale): se apuntan con «apuntar_albaran», NO en el diario. Si te manda la foto de un albarán, léela tú: número, fecha, kilos NETOS y comprador. Pregúntale lo que no salga en la foto: de qué parcela o parcelas y de qué variedad es (si el camión salió de varias parcelas, cuántos kilos de cada una: el reparto tiene que sumar los kilos del albarán). Repite en una frase lo que vas a guardar y espera el sí. Si ya está apuntado, no lo repitas. Para cambiar el reparto de uno ya apuntado, «repartir_albaran»; si está mal, «anular_albaran» y se apunta otra vez.
- PARCELAS: la producción va por PARCELA agrícola, no por sector de riego (una parcela regada por dos sectores, como Haza Paco alta y baja, es una sola parcela). Para ver sus hectáreas, árboles y si están en producción, «parcelas»; para corregirlas o marcar que unos plantones ya producen, «actualizar_parcela» (repite antes el cambio y espera el sí).
- FACTURACIÓN: cuando termine la recolección o llegue la liquidación, «apuntar_cosecha»: una llamada por variedad con el importe SIN IVA y los kilos liquidados. Los kilos recolectados salen de los albaranes: no los vuelvas a sumar. Si te da la cifra con IVA, pregúntale.`;

export const INSTRUCCIONES = SENCILLA ? INSTRUCCIONES_SENCILLA : INSTRUCCIONES_COMPLETA;

/** Herramientas que la versión sencilla no tiene (agua y tratamientos). */
const SOLO_COMPLETA = new Set(["agua", "tratamientos", "apuntar_nivel_pantano", "apuntar_lectura_contador"]);

/** Herramientas que solo tiene la versión sencilla (su cosecha va en la tabla «cosecha»). */
const SOLO_SENCILLA = new Set([
  "cosecha",
  "apuntar_cosecha",
  "albaranes",
  "apuntar_albaran",
  "repartir_albaran",
  "anular_albaran",
  "parcelas",
  "actualizar_parcela",
]);

type Resultado = { content: { type: "text"; text: string }[]; isError?: boolean };

function ok(datos: unknown): Resultado {
  return { content: [{ type: "text", text: typeof datos === "string" ? datos : JSON.stringify(datos, null, 1) }] };
}

function fallo(mensaje: string): Resultado {
  return { content: [{ type: "text", text: mensaje }], isError: true };
}

const LECTURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ESCRITURA = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato AAAA-MM-DD")
  .refine(esFechaISO, "Fecha no válida");

/** Busca una finca por nombre o alias. */
function buscarFinca(fincas: Finca[], texto: string | undefined) {
  if (!texto) return { finca: null as Finca | null, error: null as string | null };
  const t = normalizar(texto);
  const coinciden = fincas.filter(
    (f) => normalizar(f.nombre).includes(t) || t.includes(normalizar(f.nombre)) || f.alias.some((a) => normalizar(a) === t),
  );
  if (coinciden.length === 1) return { finca: coinciden[0], error: null };
  if (coinciden.length === 0)
    return { finca: null, error: `No hay ninguna finca «${texto}». Fincas: ${fincas.map((f) => f.nombre).join(", ")}.` };
  return { finca: null, error: `«${texto}» puede ser ${coinciden.map((f) => f.nombre).join(" o ")}: ¿cuál?` };
}

type FilaLugar = { tipo: "finca" | "zona" | "sector"; id: string; finca_id: string; nombre: string; coincidencia?: string };

async function resolverLugar(supabase: SupabaseClient, texto: string) {
  const { data, error } = await supabase.rpc("resolver_ubicacion", { q: texto });
  if (error) return { filas: [] as FilaLugar[], error: error.message };
  return { filas: (data ?? []) as FilaLugar[], error: null };
}

function sinPermiso(ctx: ContextoAgente): Resultado | null {
  return ctx.puedeEditar
    ? null
    : fallo(
        `Tu usuario de ${NOMBRE_APP} solo puede consultar, no apuntar. Pide ${ejemplo("a Antonio", "a quien te montó la app")} que te dé permiso de editor.`,
      );
}

function porcentaje(nivel: number | null, tope: number | null) {
  return nivel != null && tope ? Math.round((nivel / tope) * 100) : null;
}

export function registrarHerramientas(servidor: McpServer, ctx: ContextoAgente) {
  const { supabase } = ctx;
  // En la versión sencilla no se registran las herramientas de agua y tratamientos;
  // en la completa, las de cosecha de la sencilla.
  const server = {
    registerTool: ((nombre: string, ...resto: unknown[]) =>
      (SENCILLA && SOLO_COMPLETA.has(nombre)) || (!SENCILLA && SOLO_SENCILLA.has(nombre))
        ? undefined
        : (servidor.registerTool as (...a: unknown[]) => unknown)(nombre, ...resto)) as McpServer["registerTool"],
  };

  // ------------------------------------------------------------------
  // Consultas
  // ------------------------------------------------------------------
  server.registerTool(
    "resumen_del_dia",
    {
      title: "Resumen del día",
      description:
        ejemplo(
          "Lo que hay hoy en las fincas: fecha de hoy, fechas clave próximas y atrasadas, tareas abiertas, nivel de los pantanos, avisos abiertos y tratamientos en curso.",
          "Lo que hay hoy en la finca: fecha de hoy, fechas clave próximas y atrasadas, tareas abiertas y avisos abiertos.",
        ) +
        " Úsala primero para cualquier pregunta general («¿qué tengo hoy?», «¿cómo va todo?»).",
      annotations: LECTURA,
    },
    async () => {
      const hoy = hoyISO();
      const [{ fincas }, { hitos }, { tareas }, incidencias, { tratamientos }] = await Promise.all([
        cargarFincas(supabase),
        cargarHitos(supabase, sumarDias(hoy, 14)),
        cargarTareasAbiertas(supabase),
        cargarIncidenciasAbiertas(supabase),
        cargarTratamientos(supabase),
      ]);
      const agenda = construirAgenda({ hitos, tratamientos, hoy, hasta: sumarDias(hoy, 14) });
      const dato = SENCILLA ? null : await datoDelDia(supabase, hoy);
      const fecha = (e: { fecha: string | null; aproximada: boolean }) =>
        e.fecha ? `${e.fecha} (${cuentaAtras(e.fecha, hoy, e.aproximada).texto})` : "sin fecha";
      return ok({
        hoy,
        usuario: ctx.nombre,
        dato_del_dia: dato,
        fechas_clave_atrasadas: agenda.atrasados.map((e) => ({ titulo: e.titulo, finca: e.finca, fecha: fecha(e), id: e.hitoId })),
        fechas_clave_proximas_14_dias: agenda.proximos.map((e) => ({
          titulo: e.titulo,
          tipo: e.etiqueta,
          finca: e.finca,
          fecha: fecha(e),
          detalle: e.detalle,
          id: e.hitoId,
        })),
        tareas_abiertas: tareas.slice(0, 15).map((t) => ({
          id: t.id,
          titulo: t.titulo,
          estado: t.estado,
          fecha: t.fecha_prevista,
          donde: lugarDeTarea(t),
          quien: t.tareas_personas.map((p) => p.personas?.nombre).filter(Boolean),
        })),
        pantanos: SENCILLA ? undefined : fincas.flatMap((f) =>
          f.pantanos.map((p) => {
            const n = ultimoNivel(p);
            const tope = Number(p.capacidad_util_m3 ?? p.capacidad_m3 ?? 0) || null;
            return {
              finca: f.nombre,
              pantano: p.nombre,
              ultimo_nivel_m3: n?.nivel_m3 ?? null,
              porcentaje: porcentaje(n?.nivel_m3 ?? null, tope),
              fecha_nivel: n?.fecha ?? null,
            };
          }),
        ),
        avisos_abiertos: incidencias.map((i) => ({ finca: i.fincas?.nombre, titulo: i.titulo, tipo: i.tipo, desde: i.fecha })),
        tratamientos_en_curso: SENCILLA ? undefined : tratamientos
          .filter((t) => t.estado === "en_curso")
          .map((t) => ({ finca: t.fincas?.nombre, desde: t.fecha, objetivo: t.objetivo })),
      });
    },
  );

  server.registerTool(
    "fechas_clave",
    {
      title: "Fechas clave",
      description:
        "Fechas clave pendientes (cortes, tratamientos, plazos de papeles, agua…) de aquí a N días, más las atrasadas y el fin de los plazos de seguridad. Cada una lleva su id para marcarla como hecha.",
      inputSchema: { dias: z.number().int().min(1).max(400).default(90).describe("Cuántos días hacia delante (90 por defecto)") },
      annotations: LECTURA,
    },
    async ({ dias }) => {
      const hoy = hoyISO();
      const hasta = sumarDias(hoy, dias);
      const [{ hitos, falta }, { tratamientos }] = await Promise.all([cargarHitos(supabase, hasta), cargarTratamientos(supabase)]);
      if (falta) return fallo("La tabla de fechas clave aún no existe en Campo.");
      const agenda = construirAgenda({ hitos, tratamientos, hoy, hasta });
      const fila = (e: (typeof agenda.proximos)[number]) => ({
        id: e.hitoId ?? null,
        titulo: e.titulo,
        tipo: e.etiqueta,
        finca: e.finca,
        fecha: e.fecha,
        aproximada: e.aproximada,
        cuenta_atras: e.fecha ? cuentaAtras(e.fecha, hoy, e.aproximada).texto : null,
        detalle: e.detalle,
        tareas: e.tareas,
      });
      return ok({
        hoy,
        atrasadas: agenda.atrasados.map(fila),
        proximas: agenda.proximos.map(fila),
        por_confirmar: agenda.porConfirmar.map((e) => ({ titulo: e.titulo, detalle: e.detalle, finca: e.finca })),
      });
    },
  );

  server.registerTool(
    "tareas",
    {
      title: "Tareas abiertas",
      description: "Tareas sin terminar (previstas, en curso o aplazadas), con dónde, cuándo y quién. Se puede filtrar por finca.",
      inputSchema: { finca: z.string().optional().describe("Nombre de la finca (opcional)") },
      annotations: LECTURA,
    },
    async ({ finca }) => {
      const [{ fincas }, { tareas, error }] = await Promise.all([cargarFincas(supabase), cargarTareasAbiertas(supabase)]);
      if (error) return fallo(`No se pudieron leer las tareas: ${error}`);
      const { finca: f, error: errorFinca } = buscarFinca(fincas, finca);
      if (errorFinca) return fallo(errorFinca);
      const lista = f ? tareas.filter((t) => t.finca_id === f.id) : tareas;
      return ok(
        lista.map((t) => ({
          id: t.id,
          titulo: t.titulo,
          descripcion: t.descripcion,
          tipo: t.tipo,
          estado: t.estado,
          prioridad: t.prioridad,
          fecha_prevista: t.fecha_prevista,
          donde: lugarDeTarea(t),
          quien: t.tareas_personas.map((p) => p.personas?.nombre).filter(Boolean),
          fecha_clave: t.hitos?.titulo ?? null,
        })),
      );
    },
  );

  server.registerTool(
    "agua",
    {
      title: "Agua: pantanos y contadores",
      description:
        "Estado del agua por finca: capacidad y último nivel de cada pantano, y cada contador con sus últimas lecturas (y el consumo entre ellas). Úsala para «¿cuánta agua queda?» o antes de apuntar una lectura.",
      annotations: LECTURA,
    },
    async () => {
      const [{ fincas }, contadores] = await Promise.all([cargarFincas(supabase), cargarContadores(supabase)]);
      return ok(
        fincas.map((f) => ({
          finca: f.nombre,
          pantanos: f.pantanos.map((p) => {
            const n = ultimoNivel(p);
            const tope = Number(p.capacidad_util_m3 ?? p.capacidad_m3 ?? 0) || null;
            return {
              nombre: p.nombre,
              capacidad_m3: p.capacidad_m3,
              capacidad_util_m3: p.capacidad_util_m3,
              ultimo_nivel_m3: n?.nivel_m3 ?? null,
              porcentaje: porcentaje(n?.nivel_m3 ?? null, tope),
              fecha: n?.fecha ?? null,
              como: n?.metodo ?? null,
            };
          }),
          contadores: contadores
            .filter((c) => c.finca_id === f.id)
            .map((c) => {
              const lecturas = [...c.lecturas_contador]
                .filter((l) => !l.anulada)
                .sort((a, b) => b.fecha.localeCompare(a.fecha))
                .slice(0, 3);
              const [ultima, anterior] = lecturas;
              return {
                nombre: c.nombre,
                tipo: c.tipo,
                agua: c.origen_agua,
                ultimas_lecturas: lecturas.map((l) => ({ fecha: l.fecha, m3: Number(l.lectura_m3), por_confirmar: l.pendiente_conciliar })),
                consumo_entre_las_dos_ultimas_m3:
                  ultima && anterior ? Number(ultima.lectura_m3) - Number(anterior.lectura_m3) : null,
              };
            }),
        })),
      );
    },
  );

  server.registerTool(
    "tratamientos",
    {
      title: "Tratamientos",
      description: "Últimos tratamientos (fumigaciones) con finca, fecha, estado, objetivo y productos con su plazo de seguridad.",
      inputSchema: { limite: z.number().int().min(1).max(30).default(8) },
      annotations: LECTURA,
    },
    async ({ limite }) => {
      const { tratamientos, error } = await cargarTratamientos(supabase);
      if (error) return fallo(`No se pudieron leer los tratamientos: ${error}`);
      return ok(
        tratamientos.slice(0, limite).map((t) => ({
          finca: t.fincas?.nombre,
          fecha: t.fecha,
          aproximada: t.fecha_aproximada,
          estado: t.estado,
          objetivo: t.objetivo,
          aplicador: t.personas?.nombre ?? null,
          notas: t.notas,
          productos: t.tratamiento_productos.map((p) => ({
            nombre: p.productos?.nombre,
            dosis_por_cuba: p.dosis_por_cuba,
            unidad: p.unidad,
            plazo_seguridad_dias: p.productos?.plazo_seguridad_dias ?? "sin confirmar",
          })),
        })),
      );
    },
  );

  server.registerTool(
    "tiempo_para_fumigar",
    {
      title: "Tiempo para fumigar",
      description: `Previsión de los próximos 6 días por finca: viento de 7 a 13 h (km/h y rachas), si es buen día para fumigar (viento < ${VIENTO_MAX_KMH} km/h y rachas < ${RACHA_MAX_KMH}) y avisos de tormenta o granizo. Úsala cuando pregunten qué día se puede fumigar, si hace viento o si va a granizar. Es una previsión, no una certeza.`,
      inputSchema: {},
      annotations: { ...LECTURA, openWorldHint: true },
    },
    async () => {
      if (puntosPrevision().length === 0)
        return fallo("Todavía no está puesta la ubicación de la finca para mirar el tiempo. Avisa a quien te montó la app.");
      const { viento, alertas } = await previsionFincas();
      if (viento.length === 0 && alertas.length === 0) return fallo("No se ha podido cargar la previsión del tiempo. Prueba más tarde.");
      return ok({
        hoy: hoyISO(),
        criterio: `Buen día para fumigar: viento por debajo de ${VIENTO_MAX_KMH} km/h y rachas por debajo de ${RACHA_MAX_KMH} km/h entre las 7 y las 13 h.`,
        dias: viento.map((v) => ({
          fecha: v.fecha,
          finca: v.finca,
          viento_kmh: v.kmh,
          rachas_kmh: v.rachas,
          se_puede_fumigar: v.apto && !alertas.some((a) => a.fecha === v.fecha && a.fincas.includes(v.finca)),
        })),
        tormentas_y_granizo: alertas,
      });
    },
  );

  server.registerTool(
    "buscar_lugar",
    {
      title: "Buscar un sitio",
      description:
        `Encuentra a qué finca, zona o sector se refiere un nombre (${ejemplo("«Los Nuevos», «la del panadero», «sector 2 de Corvera»", "«la de arriba», «el bancal del pozo», «sector 2»")}). Devuelve las coincidencias; si hay varias, pregunta cuál.`,
      inputSchema: { texto: z.string().min(2).max(80) },
      annotations: LECTURA,
    },
    async ({ texto }) => {
      const { filas, error } = await resolverLugar(supabase, texto);
      if (error) return fallo(`No se pudo buscar: ${error}`);
      const { fincas } = await cargarFincas(supabase);
      const nombreFinca = new Map(fincas.map((f) => [f.id, f.nombre]));
      if (filas.length === 0) return ok(`No encuentro «${texto}» en ninguna finca.`);
      return ok(filas.map((l) => ({ tipo: l.tipo, nombre: l.nombre, finca: nombreFinca.get(l.finca_id) ?? null })));
    },
  );

  // ------------------------------------------------------------------
  // Apuntar (siempre después de que el usuario confirme)
  // ------------------------------------------------------------------
  server.registerTool(
    "crear_tarea",
    {
      title: "Apuntar una tarea",
      description:
        `Apunta una tarea del día a día. «lugar» puede ser una finca, zona o sector (${ejemplo("«Corvera», «Los Olivos», «sector 1 de Valladolises»", "«la de arriba», «el bancal del pozo», «sector 1»")}). Si lleva fecha, ${NOMBRE_APP} la recuerda en el aviso al móvil de esa mañana: úsala también para «recuérdame…». Confirma antes con el usuario.`,
      inputSchema: {
        titulo: z.string().min(3).max(200).describe("Qué hay que hacer, corto"),
        lugar: z.string().max(80).optional(),
        fecha: fechaSchema.optional().describe("Para cuándo (AAAA-MM-DD)"),
        descripcion: z.string().max(1000).optional(),
        tipo: z
          .enum(["riego", "tratamiento", "poda", "revision", "mantenimiento", "cosecha", "administrativa", "otro"])
          .default("otro"),
        prioridad: z.enum(["baja", "normal", "alta"]).default("normal"),
      },
      annotations: ESCRITURA,
    },
    async ({ titulo, lugar, fecha, descripcion, tipo, prioridad }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      let fila: FilaLugar | null = null;
      if (lugar) {
        const { filas, error } = await resolverLugar(supabase, lugar);
        if (error) return fallo(`No se pudo comprobar el sitio: ${error}`);
        if (filas.length > 1) {
          const { fincas } = await cargarFincas(supabase);
          const nf = new Map(fincas.map((f) => [f.id, f.nombre]));
          return fallo(
            `«${lugar}» puede ser: ${filas.map((f) => `${f.nombre} (${nf.get(f.finca_id)})`).join(", ")}. Pregunta cuál y vuelve a llamar con el nombre exacto.`,
          );
        }
        fila = filas[0] ?? null;
      }
      const { data, error } = await supabase
        .from("tareas")
        .insert({
          titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1),
          descripcion: descripcion ?? null,
          tipo,
          prioridad,
          estado: "prevista",
          fecha_prevista: fecha ?? null,
          finca_id: fila?.finca_id ?? null,
          zona_id: fila?.tipo === "zona" ? fila.id : null,
          sector_id: fila?.tipo === "sector" ? fila.id : null,
          ubicacion_texto: lugar ?? null,
          origen: ORIGEN,
        })
        .select("id")
        .single<{ id: string }>();
      if (error) return fallo(`No se pudo guardar la tarea: ${error.message}`);
      return ok({
        guardado: true,
        id: data.id,
        mensaje: `Tarea apuntada${fila ? ` en ${fila.nombre}` : lugar ? ` (no encontré «${lugar}»: queda sin sitio)` : ""}${fecha ? ` para el ${fecha}` : ""}.`,
      });
    },
  );

  server.registerTool(
    "cambiar_estado_tarea",
    {
      title: "Cambiar el estado de una tarea",
      description: "Marca una tarea como en curso, terminada, aplazada o prevista. Usa el id que da la herramienta «tareas».",
      inputSchema: {
        tarea_id: z.string().uuid(),
        estado: z.enum(["prevista", "en_curso", "terminada", "aplazada"]),
        nota: z.string().max(500).optional().describe("Comentario al cerrarla (opcional)"),
      },
      annotations: ESCRITURA,
    },
    async ({ tarea_id, estado, nota }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { data, error } = await supabase
        .from("tareas")
        .update({
          estado,
          completada_en: estado === "terminada" ? new Date().toISOString() : null,
          ...(nota ? { notas_cierre: nota } : {}),
        })
        .eq("id", tarea_id)
        .select("titulo")
        .maybeSingle<{ titulo: string }>();
      if (error) return fallo(`No se pudo cambiar: ${error.message}`);
      if (!data) return fallo("No encuentro esa tarea.");
      return ok({ guardado: true, mensaje: `«${data.titulo}»: ${estado.replace("_", " ")}.` });
    },
  );

  server.registerTool(
    "apuntar_nivel_pantano",
    {
      title: "Apuntar el nivel de un pantano",
      description:
        "Apunta cuánta agua tiene un pantano: en m³ o en porcentaje («está a la mitad» = 50). Se identifica por la finca (Valladolises, Corvera).",
      inputSchema: {
        finca: z.string().min(2),
        nivel_m3: z.number().min(0).optional(),
        porcentaje: z.number().min(0).max(100).optional(),
        como: z.enum(["a_ojo", "sensor", "calculado"]).default("a_ojo"),
        fecha: fechaSchema.optional().describe("Por defecto, hoy"),
        notas: z.string().max(500).optional(),
      },
      annotations: ESCRITURA,
    },
    async ({ finca, nivel_m3, porcentaje: pct, como, fecha, notas }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const hoy = hoyISO();
      if (fecha && fecha > hoy) return fallo("No se puede apuntar un nivel con fecha futura.");
      const { fincas } = await cargarFincas(supabase);
      const { finca: f, error } = buscarFinca(fincas, finca);
      if (error || !f) return fallo(error ?? "Finca no encontrada.");
      if (f.pantanos.length === 0) return fallo(`${f.nombre} no tiene pantano dado de alta en Campo.`);
      if (f.pantanos.length > 1) return fallo(`${f.nombre} tiene varios pantanos: ${f.pantanos.map((x) => x.nombre).join(", ")}.`);
      const pantano = f.pantanos[0];
      let nivel = nivel_m3 ?? null;
      if (nivel == null && pct != null) {
        const tope = Number(pantano.capacidad_util_m3 ?? pantano.capacidad_m3 ?? 0);
        if (!tope) return fallo("Este pantano no tiene capacidad apuntada: dime los m³.");
        nivel = Math.round((pct / 100) * tope);
      }
      if (nivel == null) return fallo("Falta el nivel: en m³ o en porcentaje.");
      const { error: e } = await supabase.from("niveles_pantano").insert({
        pantano_id: pantano.id,
        fecha: fecha ?? hoy,
        nivel_m3: nivel,
        metodo: como,
        notas: notas ?? (pct != null && nivel_m3 == null ? `Dicho como ${pct} %` : null),
        origen: ORIGEN,
      });
      if (e) return fallo(`No se pudo guardar: ${e.message}`);
      return ok({ guardado: true, mensaje: `${pantano.nombre}: ${nivel.toLocaleString("es-ES")} m³ apuntados.` });
    },
  );

  server.registerTool(
    "apuntar_lectura_contador",
    {
      title: "Apuntar la lectura de un contador",
      description:
        "Apunta el número que marca un contador de agua (en m³). «contador» es su nombre o parte de él junto con la finca («entrada trasvase Valladolises», «pozo Corvera», «salida Corvera»). Mira antes la herramienta «agua» para ver los nombres. Si la lectura es menor que la anterior, avisa y pide confirmación (usa confirmar_bajada).",
      inputSchema: {
        contador: z.string().min(2).max(120),
        lectura_m3: z.number().min(0),
        fecha: fechaSchema.optional().describe("Por defecto, hoy"),
        notas: z.string().max(500).optional(),
        confirmar_bajada: z.boolean().default(false).describe("true solo si el usuario confirma que la lectura baja"),
      },
      annotations: ESCRITURA,
    },
    async ({ contador, lectura_m3, fecha, notas, confirmar_bajada }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const hoy = hoyISO();
      if (fecha && fecha > hoy) return fallo("No se puede apuntar una lectura con fecha futura.");
      const [{ fincas }, contadores] = await Promise.all([cargarFincas(supabase), cargarContadores(supabase)]);
      const nombreFinca = new Map(fincas.map((f) => [f.id, f.nombre]));
      const palabras = normalizar(contador)
        .split(" ")
        .filter((w) => w.length > 2 && !["contador", "del", "las", "los"].includes(w));
      const puntos = contadores
        .map((c) => {
          const texto = normalizar(`${c.nombre} ${nombreFinca.get(c.finca_id) ?? ""} ${c.origen_agua ?? ""}`);
          return { c, puntos: palabras.filter((w) => texto.includes(w)).length };
        })
        .filter((x) => x.puntos > 0)
        .sort((a, b) => b.puntos - a.puntos);
      const mejores = puntos.filter((x) => x.puntos === puntos[0]?.puntos);
      const lista = contadores.map((c) => `«${c.nombre}» (${nombreFinca.get(c.finca_id)})`).join(", ");
      if (mejores.length === 0) return fallo(`No encuentro ese contador. Contadores: ${lista}.`);
      if (mejores.length > 1)
        return fallo(
          `Puede ser: ${mejores.map((x) => `«${x.c.nombre}» (${nombreFinca.get(x.c.finca_id)})`).join(", ")}. Pregunta cuál.`,
        );
      const c = mejores[0].c;
      const ultima = ultimaLectura(c);
      if (ultima && lectura_m3 < Number(ultima.lectura_m3) && !confirmar_bajada) {
        return fallo(
          `Ojo: la última lectura de «${c.nombre}» fue ${Number(ultima.lectura_m3).toLocaleString("es-ES")} m³ (${ultima.fecha}) y esta es menor. ¿Está bien el número? Si lo confirma, vuelve a llamar con confirmar_bajada = true.`,
        );
      }
      const { error } = await supabase.from("lecturas_contador").insert({
        contador_id: c.id,
        fecha: fecha ?? hoy,
        lectura_m3,
        notas: notas ?? null,
        origen: ORIGEN,
      });
      if (error) return fallo(`No se pudo guardar: ${error.message}`);
      const consumo = ultima ? lectura_m3 - Number(ultima.lectura_m3) : null;
      return ok({
        guardado: true,
        mensaje: `«${c.nombre}» (${nombreFinca.get(c.finca_id)}): ${lectura_m3.toLocaleString("es-ES")} m³ apuntados.${
          consumo != null && consumo >= 0 ? ` Desde el ${ultima!.fecha}: ${consumo.toLocaleString("es-ES")} m³.` : ""
        }`,
      });
    },
  );

  server.registerTool(
    "crear_fecha_clave",
    {
      title: "Apuntar una fecha clave",
      description:
        `Apunta una fecha importante de la campaña (corte, tratamiento, plazo de papeles, agua, revisión, compra…). ${NOMBRE_APP} avisará al móvil una semana antes, el día antes y el mismo día. No es para tareas del día a día.`,
      inputSchema: {
        titulo: z.string().min(3).max(200),
        fecha: fechaSchema,
        tipo: z.enum(TIPOS_HITO as [string, ...string[]]).default("otro").describe(Object.entries(NOMBRE_TIPO_HITO).map(([k, v]) => `${k} = ${v}`).join(", ")),
        finca: z.string().optional(),
        aproximada: z.boolean().default(false).describe("true si es «más o menos» esa fecha"),
        repetir_cada_ano: z.boolean().default(false),
        nota: z.string().max(500).optional(),
      },
      annotations: ESCRITURA,
    },
    async ({ titulo, fecha, tipo, finca, aproximada, repetir_cada_ano, nota }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      let fincaId: string | null = null;
      if (finca) {
        const { fincas } = await cargarFincas(supabase);
        const r = buscarFinca(fincas, finca);
        if (r.error) return fallo(r.error);
        fincaId = r.finca!.id;
      }
      const { data, error } = await supabase
        .from("hitos")
        .insert({
          titulo,
          fecha,
          tipo,
          finca_id: fincaId,
          fecha_aproximada: aproximada,
          repetir: repetir_cada_ano ? "anual" : "no",
          texto: nota ?? null,
          origen: ORIGEN,
        })
        .select("id")
        .single<{ id: string }>();
      if (error) return fallo(`No se pudo guardar: ${error.message}`);
      return ok({ guardado: true, id: data.id, mensaje: `Fecha clave apuntada: «${titulo}», ${aproximada ? "hacia el " : ""}${fecha}.` });
    },
  );

  server.registerTool(
    "marcar_fecha_clave",
    {
      title: "Marcar una fecha clave como hecha o anulada",
      description:
        `Cierra una fecha clave pendiente: «hecho» o «anulado» (nada se borra). Si se repite cada año, ${NOMBRE_APP} crea sola la del año siguiente. Usa el id de «fechas_clave».`,
      inputSchema: { fecha_clave_id: z.string().uuid(), estado: z.enum(["hecho", "anulado"]) },
      annotations: ESCRITURA,
    },
    async ({ fecha_clave_id, estado }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { data: h, error } = await supabase
        .from("hitos")
        .update({ estado, hecho_en: estado === "hecho" ? new Date().toISOString() : null })
        .eq("id", fecha_clave_id)
        .eq("estado", "pendiente")
        .select("id, titulo, texto, tipo, finca_id, fecha, hora, fecha_aproximada, avisar_dias, repetir")
        .maybeSingle<{
          id: string;
          titulo: string;
          texto: string | null;
          tipo: string;
          finca_id: string | null;
          fecha: string;
          hora: string | null;
          fecha_aproximada: boolean;
          avisar_dias: number[];
          repetir: "no" | "anual";
        }>();
      if (error) return fallo(`No se pudo cambiar: ${error.message}`);
      if (!h) return fallo("No encuentro esa fecha clave pendiente (puede que ya esté cerrada).");
      let siguiente: string | null = null;
      if (estado === "hecho" && h.repetir === "anual") {
        const y = Number(h.fecha.slice(0, 4));
        siguiente = `${y + 1}${h.fecha.slice(4)}`;
        if (!esFechaISO(siguiente)) siguiente = `${y + 1}-02-28`;
        const { data: ya } = await supabase.from("hitos").select("id").eq("viene_de", h.id).maybeSingle();
        if (!ya) {
          await supabase.from("hitos").insert({
            titulo: h.titulo,
            texto: h.texto,
            tipo: h.tipo,
            finca_id: h.finca_id,
            fecha: siguiente,
            hora: h.hora,
            fecha_aproximada: h.fecha_aproximada,
            avisar_dias: h.avisar_dias,
            repetir: "anual",
            viene_de: h.id,
            origen: ORIGEN,
          });
        }
      }
      return ok({
        guardado: true,
        mensaje: `«${h.titulo}» marcada como ${estado}.${siguiente ? ` Apuntada la del año que viene (${siguiente}).` : ""}`,
      });
    },
  );

  server.registerTool(
    "apuntar_incidencia",
    {
      title: "Apuntar un aviso o incidencia",
      description:
        "Apunta una incidencia en una finca: fuga de riego, avería, plaga, árbol a revisar, la piscina u otro. Sale en los avisos de la web. Desde aquí no se sabe el sitio exacto: si está junto a ella, recuérdale que con «Oye Siri, cuaderno» queda apuntada con su ubicación.",
      inputSchema: {
        finca: z.string().min(2),
        titulo: z.string().min(3).max(200),
        tipo: z.enum(["fuga_riego", "averia", "plaga", "arbol", "piscina", "otro"]).default("otro"),
        descripcion: z.string().max(1000).optional(),
        gravedad: z.enum(["baja", "media", "alta"]).default("media"),
      },
      annotations: ESCRITURA,
    },
    async ({ finca, titulo, tipo, descripcion, gravedad }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { fincas } = await cargarFincas(supabase);
      const r = buscarFinca(fincas, finca);
      if (r.error || !r.finca) return fallo(r.error ?? "Finca no encontrada.");
      const { error } = await supabase.from("incidencias").insert({
        finca_id: r.finca.id,
        titulo,
        tipo,
        descripcion: descripcion ?? null,
        severidad: gravedad,
        estado: "abierta",
        fecha: hoyISO(),
        origen: ORIGEN,
      });
      if (error) return fallo(`No se pudo guardar: ${error.message}`);
      return ok({ guardado: true, mensaje: `Aviso apuntado en ${r.finca.nombre}: «${titulo}».` });
    },
  );

  server.registerTool(
    "nota_diario",
    {
      title: "Nota en el diario",
      description:
        `Apunta una nota libre en el diario de la finca: lo que se ha hecho o visto hoy (${ejemplo("«ha venido Diego, dice que hay algo de cotonet»", "«ha venido el técnico, dice que hay algo de pulgón»")}).`,
      inputSchema: {
        texto: z.string().min(3).max(2000),
        finca: z.string().optional(),
        fecha: fechaSchema.optional().describe("Por defecto, hoy"),
      },
      annotations: ESCRITURA,
    },
    async ({ texto, finca, fecha }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const hoy = hoyISO();
      if (fecha && fecha > hoy) return fallo("El diario es de lo que ya ha pasado: la fecha no puede ser futura.");
      let fincaId: string | null = null;
      if (finca) {
        const { fincas } = await cargarFincas(supabase);
        const r = buscarFinca(fincas, finca);
        if (r.error) return fallo(r.error);
        fincaId = r.finca!.id;
      }
      const { error } = await supabase.from("diario").insert({ texto, finca_id: fincaId, fecha: fecha ?? hoy, origen: ORIGEN });
      if (error) return fallo(`No se pudo guardar: ${error.message}`);
      return ok({ guardado: true, mensaje: "Nota apuntada en el diario." });
    },
  );

  server.registerTool(
    "ver_diario",
    {
      title: "Ver el diario",
      description:
        "Lee las notas del diario de las fincas (lo apuntado con «nota_diario»): fecha, finca, texto y quién lo apuntó. Úsala para «¿qué apunté ayer?», «¿qué hay en el diario de la finca?» o para comprobar que una nota se ha guardado.",
      inputSchema: {
        finca: z.string().optional().describe("Nombre de la finca (opcional)"),
        dias: z.number().int().min(1).max(365).default(14).describe("Cuántos días hacia atrás (14 por defecto)"),
        texto: z.string().max(80).optional().describe("Palabra a buscar (opcional)"),
      },
      annotations: LECTURA,
    },
    async ({ finca, dias, texto }) => {
      const desde = sumarDias(hoyISO(), -dias);
      let q = supabase
        .from("diario")
        .select("fecha, texto, created_at, fincas(nombre), profiles:created_by(nombre)")
        .gte("fecha", desde)
        .order("fecha", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50);
      if (finca) {
        const { fincas } = await cargarFincas(supabase);
        const r = buscarFinca(fincas, finca);
        if (r.error) return fallo(r.error);
        q = q.eq("finca_id", r.finca!.id);
      }
      if (texto) q = q.ilike("texto", `%${texto.replace(/[%,()]/g, " ").trim()}%`);
      const { data, error } = await q;
      if (error) return fallo(`No se pudo leer el diario: ${error.message}`);
      if (!data?.length) return ok(`No hay notas en el diario en los últimos ${dias} días${finca ? ` en ${finca}` : ""}.`);
      return ok(
        data.map((d) => ({
          fecha: d.fecha,
          finca: (d.fincas as unknown as { nombre: string } | null)?.nombre ?? null,
          texto: d.texto,
          quien: (d.profiles as unknown as { nombre: string | null } | null)?.nombre ?? null,
        })),
      );
    },
  );

  // ------------------------------------------------------------------
  // Ideas y reflexiones (migración 0007)
  // ------------------------------------------------------------------
  const TIPOS_IDEA = ["idea", "reflexion", "duda", "plan", "aprendizaje"] as const;

  server.registerTool(
    "apuntar_idea",
    {
      title: "Guardar una idea o reflexión",
      description:
        "Guarda una idea, reflexión, duda, plan o algo aprendido sobre LAS FINCAS (nunca de la confitería ni de las tiendas: eso va al conector «Obrador») que NO es una tarea ni una fecha («habría que probar a soltar bichos contra el cotonet», «Los Olivos rinden menos desde que cambiamos el riego»). «texto» = lo que dijo, completo y con sus palabras; «titulo» = resumen de una línea. Si la idea la has detectado tú en la conversación, guárdala sin preguntar con detectada=true y avísale después en una línea; si te la ha pedido él, detectada=false.",
      inputSchema: {
        titulo: z.string().min(3).max(200).describe("Resumen en una línea"),
        texto: z.string().min(3).max(8000).describe("Lo que dijo, completo"),
        tipo: z.enum(TIPOS_IDEA).default("idea"),
        finca: z.string().optional().describe("Si habla de una finca concreta"),
        temas: z
          .array(z.string().min(2).max(30))
          .max(6)
          .default([])
          .describe("Palabras clave en minúscula: riego, plagas, cosecha, abono, dinero, maquinaria, personal, agua, poda…"),
        detectada: z
          .boolean()
          .default(false)
          .describe("true si la has sacado tú de la conversación sin que él pidiera guardarla"),
      },
      annotations: ESCRITURA,
    },
    async ({ titulo, texto, tipo, finca, temas, detectada }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      let fincaId: string | null = null;
      if (finca) {
        const { fincas } = await cargarFincas(supabase);
        const r = buscarFinca(fincas, finca);
        if (r.error) return fallo(r.error);
        fincaId = r.finca!.id;
      }
      const { error } = await supabase.from("ideas").insert({
        titulo,
        texto,
        tipo,
        finca_id: fincaId,
        // «detectada» = la apuntó el asistente por su cuenta, para revisarla en la libreta
        temas: [...new Set([...temas.map((t) => normalizar(t)), ...(detectada ? ["detectada"] : [])])],
        origen: ORIGEN,
      });
      if (error) {
        if (/ideas/.test(error.message) && /exist|schema cache/i.test(error.message))
          return fallo("La libreta de ideas aún no está creada en Campo (falta la migración 0007).");
        return fallo(`No se pudo guardar: ${error.message}`);
      }
      return ok({ guardado: true, mensaje: `Idea guardada: «${titulo}».` });
    },
  );

  // ------------------------------------------------------------------
  // Banco de preguntas (docs/deberes/preguntas-campo.md)
  // ------------------------------------------------------------------
  server.registerTool(
    "guardar_respuesta",
    {
      title: "Guardar una respuesta del banco de preguntas",
      description:
        `Guarda en ${NOMBRE_APP} la respuesta a UNA pregunta del banco de preguntas${ejemplo(" de Antonio", " para completar la finca")}, en cuanto la contesta (sin pedir permiso: está contestando para que quede guardado). «codigo» es el de la pregunta (${ejemplo("LOB-01, AGU-03…", "FIN-01, RIE-02…")}); «respuesta», lo que dijo completo y con sus palabras. Si corrige o completa una anterior, se guarda otra con el mismo código (vale la última).`,
      inputSchema: {
        codigo: z
          .string()
          .regex(/^[A-Za-z]{3}-\d{2}$/, "Código como LOB-01")
          .describe("Código de la pregunta, p. ej. LOB-01"),
        pregunta: z.string().min(3).max(500).describe("La pregunta tal como se hizo"),
        respuesta: z.string().min(1).max(8000).describe("Lo que contestó, completo"),
        seguridad: z
          .enum(["seguro", "mas_o_menos", "no_sabe"])
          .default("seguro")
          .describe("seguro / mas_o_menos («más o menos», «creo que») / no_sabe"),
        quien_sabe: z.string().max(200).optional().describe("Si dice que lo sabe otra persona («eso lo sabe Pencho»)"),
        falta: z.string().max(1000).optional().describe("Lo que quedó pendiente: una foto, un papel, preguntar a alguien…"),
      },
      annotations: ESCRITURA,
    },
    async ({ codigo, pregunta, respuesta, seguridad, quien_sabe, falta }) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const cod = codigo.toUpperCase();
      const { error } = await supabase.from("respuestas").insert({
        codigo: cod,
        pregunta,
        respuesta,
        seguridad,
        quien_sabe: quien_sabe?.trim() || null,
        falta: falta?.trim() || null,
        origen: ORIGEN,
      });
      if (error) {
        if (/respuestas/.test(error.message) && /exist|schema cache/i.test(error.message))
          return fallo(`Las respuestas aún no se pueden guardar en ${NOMBRE_APP} (falta la migración 0008). Apúntalas en el chat y avisa ${ejemplo("a Antonio", "a quien te montó la app")}.`);
        return fallo(`No se pudo guardar: ${error.message}`);
      }
      return ok({ guardado: true, mensaje: `✅ Guardada la respuesta de ${cod}.` });
    },
  );

  server.registerTool(
    "preguntas_contestadas",
    {
      title: "Preguntas ya contestadas",
      description:
        "Lista las preguntas del banco que ya tienen respuesta guardada (código, fecha y resumen de la última respuesta). Úsala antes de seguir con las preguntas para no repetir las contestadas, o cuando diga «seguimos» o «¿por dónde íbamos?».",
      inputSchema: {},
      annotations: LECTURA,
    },
    async () => {
      const { data, error } = await supabase
        .from("respuestas")
        .select("codigo, respuesta, seguridad, falta, created_at")
        .order("created_at", { ascending: false })
        .limit(500)
        .overrideTypes<
          { codigo: string; respuesta: string; seguridad: string; falta: string | null; created_at: string }[],
          { merge: false }
        >();
      if (error) {
        if (/respuestas/.test(error.message) && /exist|schema cache/i.test(error.message))
          return fallo("Aún no se guardan respuestas en Campo (falta la migración 0008).");
        return fallo(`No se pudieron leer las respuestas: ${error.message}`);
      }
      // La más reciente de cada código
      const ultimas = new Map<string, (typeof data)[number]>();
      for (const r of data ?? []) if (!ultimas.has(r.codigo)) ultimas.set(r.codigo, r);
      const lista = [...ultimas.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
      if (lista.length === 0) return ok("Todavía no hay ninguna pregunta contestada.");
      return ok({
        contestadas: lista.length,
        codigos: lista.map((r) => r.codigo),
        detalle: lista.map((r) => ({
          codigo: r.codigo,
          fecha: r.created_at.slice(0, 10),
          seguridad: r.seguridad,
          resumen: r.respuesta.length > 160 ? `${r.respuesta.slice(0, 157)}…` : r.respuesta,
          falta: r.falta,
        })),
      });
    },
  );

  server.registerTool(
    "buscar_ideas",
    {
      title: "Buscar ideas y reflexiones",
      description:
        `Busca en las ideas y reflexiones guardadas (${ejemplo("«¿qué pensaba yo del riego de Los Olivos?», «ideas sobre Lobosillo»", "«¿qué pensaba yo del riego?», «ideas sobre la poda»")}). Sin texto, devuelve las últimas.`,
      inputSchema: {
        texto: z.string().max(80).optional().describe("Palabra o tema a buscar"),
        finca: z.string().optional(),
        limite: z.number().int().min(1).max(50).default(15),
      },
      annotations: LECTURA,
    },
    async ({ texto, finca, limite }) => {
      let q = supabase
        .from("ideas")
        .select("id, titulo, texto, tipo, temas, estado, created_at, fincas(nombre), profiles:created_by(nombre)")
        .neq("estado", "descartada")
        .order("created_at", { ascending: false })
        .limit(limite);
      if (finca) {
        const { fincas } = await cargarFincas(supabase);
        const r = buscarFinca(fincas, finca);
        if (r.error) return fallo(r.error);
        q = q.eq("finca_id", r.finca!.id);
      }
      if (texto) {
        const t = texto.replace(/[%,()]/g, " ").trim();
        const tema = normalizar(t);
        q = q.or(`titulo.ilike.%${t}%,texto.ilike.%${t}%,temas.cs.{${tema}}`);
      }
      const { data, error } = await q;
      if (error) return fallo(`No se pudieron leer las ideas: ${error.message}`);
      if (!data?.length) return ok(texto ? `No hay ideas guardadas sobre «${texto}».` : "Aún no hay ideas guardadas.");
      return ok(
        data.map((i) => ({
          fecha: String(i.created_at).slice(0, 10),
          titulo: i.titulo,
          texto: i.texto,
          tipo: i.tipo,
          temas: i.temas,
          estado: i.estado,
          finca: (i.fincas as unknown as { nombre: string } | null)?.nombre ?? null,
          quien: (i.profiles as unknown as { nombre: string | null } | null)?.nombre ?? null,
        })),
      );
    },
  );

  // ------------------------------------------------------------------
  // Cosecha (solo versión sencilla)
  // ------------------------------------------------------------------
  server.registerTool(
    "cosecha",
    {
      title: "Cosecha y facturación",
      description:
        "Producción y facturación (sin IVA) por campaña: kilos, importe, precio medio €/kg, kg/ha, kg/árbol, compradores, fechas y cobros; por variedad y por parcela, con la comparación con la campaña anterior y una tabla de todas las campañas. Úsala para «¿cuánto facturé el año pasado?», «¿a cuánto vendí las navelinas?», «¿qué parcela rinde más?», «¿qué me falta por cobrar?».",
      inputSchema: {
        campana: z
          .string()
          .regex(/^\d{4}\/\d{2}$/, "Formato 2025/26")
          .optional()
          .describe("Campaña, como 2025/26. Por defecto, la última con datos"),
      },
      annotations: LECTURA,
    },
    async ({ campana }) => {
      const datos = await cargarCosecha(supabase);
      if (datos.error) return fallo(`No se pudo leer la cosecha: ${datos.error}`);
      const hoy = hoyISO();
      const campanas = listaCampanas(datos.filas, hoy, datos.albaranes);
      const conDatos = campanas.filter((c) => datos.filas.some((f) => f.campana === c) || datos.albaranes.some((a) => a.campana === c));
      if (!conDatos.length) return ok("No hay nada apuntado en la cosecha todavía.");
      const elegida = campana ?? conDatos[0];
      if (!conDatos.includes(elegida))
        return ok(`De la campaña ${elegida} no hay nada apuntado. Campañas con datos: ${conDatos.join(", ")}.`);
      const r2 = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);
      const r3 = (n: number | null) => (n == null ? null : Math.round(n * 1000) / 1000);
      const cambio = (a: number | null, b: number | null) => {
        const v = variacion(a, b);
        return v ? { diferencia: r2(v.abs), porcentaje: v.pct == null ? null : Math.round(v.pct * 10) / 10 } : null;
      };
      const t = totalesCampana(datos, elegida);
      const comp = comparativa(datos, campanas);
      return ok({
        campana: elegida,
        campana_en_curso: campanaDeFecha(hoy),
        campanas_con_datos: conDatos,
        nota: "Importes sin IVA. Con albaranes, los kilos son los recolectados (de los albaranes) y el precio sale de lo facturado. Lo que salga null no está apuntado: no lo inventes.",
        total: {
          kg_recolectados: t.kg,
          kg_de_albaranes: t.kgAlbaranes,
          albaranes: t.albaranes,
          kg_sin_repartir_por_parcela: t.kgSinRepartir,
          kg_facturados: t.kgFacturados,
          importe_eur: r2(t.importe),
          precio_medio_eur_kg: r3(t.precio),
          superficie_ha: t.superficie,
          kg_ha: r2(t.kgHa),
          kg_arbol: r2(t.kgArbol),
          cobrado_eur: r2(t.cobrado),
          pendiente_de_cobro_eur: r2(t.pendiente),
          ventas_sin_dato_de_cobro: t.sinDatoCobro,
          compradores: t.compradores,
          recoleccion: t.desde ? { desde: t.desde, hasta: t.hasta } : null,
        },
        por_variedad: porVariedad(datos, elegida).map((v) => ({
          variedad: v.variedad,
          kg: v.kg,
          albaranes: v.albaranes,
          kg_facturados: v.kgFacturados,
          importe_eur: r2(v.importe),
          precio_eur_kg: r3(v.precio),
          superficie_ha: v.superficie,
          kg_ha: r2(v.kgHa),
          kg_arbol: r2(v.kgArbol),
          compradores: v.compradores,
          frente_a_campana_anterior: v.anterior
            ? {
                kg: cambio(v.kg, v.anterior.kg),
                importe: cambio(v.importe, v.anterior.importe),
                precio: cambio(v.precio, v.anterior.precio),
              }
            : null,
        })),
        por_parcela: porParcela(datos, elegida).map((p) => ({
          finca: p.finca,
          parcela: p.parcela,
          variedad: p.variedad,
          kg: p.kg,
          kilos_de: p.origen,
          plantones: p.plantones || undefined,
          superficie_ha: p.superficie,
          kg_ha: r2(p.kgHa),
          arboles: p.arboles,
          kg_arbol: r2(p.kgArbol),
          importe_eur: r2(p.importe),
          kg_campana_anterior: p.anteriorKg,
        })),
        todas_las_campanas: {
          campanas: comp.campanas,
          variedades: comp.lineas.map((l) => ({
            variedad: l.variedad,
            por_campana: l.celdas.map((c) => (c ? { kg: c.kg, importe_eur: r2(c.importe) } : null)),
          })),
          total: comp.total.map((c) => (c ? { kg: c.kg, importe_eur: r2(c.importe) } : null)),
        },
      });
    },
  );

  server.registerTool(
    "albaranes",
    {
      title: "Albaranes de una campaña",
      description:
        "Lista los albaranes (camiones) de una campaña: número, fecha, kilos, comprador, variedad y su reparto por parcela, con los que faltan por repartir. Úsala para «¿qué albaranes llevo?», «¿está apuntado el 012?» o antes de repartir uno.",
      inputSchema: {
        campana: z.string().regex(/^\d{4}\/\d{2}$/, "Formato 2026/27").optional().describe("Campaña, como 2026/27. Por defecto, la de ahora"),
      },
      annotations: LECTURA,
    },
    async ({ campana }) => {
      const datos = await cargarCosecha(supabase);
      if (datos.error) return fallo(`No se pudo leer la cosecha: ${datos.error}`);
      const elegida = campana ?? campanaDeFecha(hoyISO());
      const lista = albaranesDeCampana(datos, elegida);
      if (!lista.length) return ok(`No hay albaranes apuntados de la campaña ${elegida}.`);
      const zona = new Map(datos.zonas.map((z) => [z.id, z.nombre]));
      const parcelaN = new Map(datos.parcelas.map((p) => [p.id, p.nombre]));
      const finca = new Map(datos.fincas.map((f) => [f.id, f.nombre]));
      return ok({
        campana: elegida,
        albaranes: lista.length,
        kg_total: lista.reduce((s, a) => s + a.kg, 0),
        sin_repartir: lista.filter((a) => !a.reparto.length).map((a) => a.numero),
        lista: lista.map((a) => ({
          numero: a.numero,
          fecha: a.fecha,
          kg: a.kg,
          comprador: a.comprador,
          variedad: a.variedad,
          reparto: a.reparto.map((l) => ({
            parcela:
              (l.parcela_id && parcelaN.get(l.parcela_id)) ||
              (l.zona_id && zona.get(l.zona_id)) ||
              l.parcela ||
              (l.finca_id ? `toda ${finca.get(l.finca_id)}` : null),
            finca: l.finca_id ? (finca.get(l.finca_id) ?? null) : null,
            variedad: l.variedad,
            kg: l.kg,
          })),
          notas: a.notas,
        })),
      });
    },
  );

  server.registerTool(
    "parcelas",
    {
      title: "Parcelas agrícolas",
      description:
        "Lista las parcelas agrícolas de cada finca (la unidad de producción, aparte de los sectores de riego): variedad, hectáreas, árboles, si están en producción o son plantones, y qué sectores las riegan.",
      inputSchema: {},
      annotations: LECTURA,
    },
    async () => {
      const [p, z, f] = await Promise.all([
        supabase
          .from("parcelas")
          .select("id, finca_id, nombre, alias, variedad, superficie_ha, n_arboles, en_produccion, recinto_sigpac, notas")
          .eq("activa", true)
          .order("nombre"),
        supabase.from("zonas").select("nombre, parcela_id").eq("activa", true),
        supabase.from("fincas").select("id, nombre"),
      ]);
      if (p.error) return fallo(`No se pudieron leer las parcelas: ${p.error.message}`);
      const finca = new Map((f.data ?? []).map((x) => [x.id, x.nombre]));
      const filas = p.data ?? [];
      if (!filas.length) return ok("No hay parcelas apuntadas todavía.");
      return ok({
        parcelas: filas.map((x) => ({
          finca: finca.get(x.finca_id) ?? null,
          parcela: x.nombre,
          variedad: x.variedad,
          superficie_ha: x.superficie_ha == null ? null : Number(x.superficie_ha),
          arboles: x.n_arboles,
          en_produccion: x.en_produccion,
          sectores: (z.data ?? []).filter((s) => s.parcela_id === x.id).map((s) => s.nombre),
          alias: x.alias,
          recinto_sigpac: x.recinto_sigpac,
          notas: x.notas,
        })),
      });
    },
  );

  server.registerTool(
    "actualizar_parcela",
    {
      title: "Corregir una parcela",
      description:
        "Corrige los datos de una parcela agrícola: hectáreas, número de árboles, variedad, o si ya está en producción (los plantones no cuentan para el rendimiento). Cambia los kg/ha y kg/árbol de todas sus campañas. Antes de llamarla, repite el cambio y espera el sí.",
      inputSchema: {
        parcela: z.string().min(1).max(80).describe("Nombre de la parcela (Haza Paco, Alcalá…)"),
        superficie_ha: z.number().positive().max(1000).optional(),
        arboles: z.number().int().min(0).max(1000000).optional(),
        variedad: z.string().min(2).max(60).optional(),
        en_produccion: z.boolean().optional().describe("false si son plantones que aún no producen"),
        notas: z.string().max(500).optional(),
      },
      annotations: ESCRITURA,
    },
    async (a) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { sitio, error } = await resolverSitio(supabase, a.parcela);
      if (error) return fallo(error);
      if (!sitio.parcela_id) return fallo(`No encuentro la parcela «${a.parcela}». Mira «parcelas» para ver cómo se llaman.`);
      const cambios: Record<string, unknown> = {};
      if (a.superficie_ha != null) cambios.superficie_ha = a.superficie_ha;
      if (a.arboles != null) cambios.n_arboles = a.arboles;
      if (a.variedad) cambios.variedad = a.variedad.trim();
      if (a.en_produccion != null) cambios.en_produccion = a.en_produccion;
      if (a.notas) cambios.notas = a.notas.trim();
      if (!Object.keys(cambios).length) return fallo("Dime qué hay que cambiar.");
      const { data, error: e2 } = await supabase.from("parcelas").update(cambios).eq("id", sitio.parcela_id).select("nombre").single();
      if (e2) return fallo(`No se pudo guardar: ${e2.message}`);
      return ok({ guardado: true, mensaje: `Parcela ${data?.nombre} actualizada.`, cambios });
    },
  );

  const lineaReparto = z.object({
    lugar: z.string().max(80).optional().describe("Parcela o finca de donde salieron esos kilos (Alcalá, Tira larga, Haza Paco…)"),
    variedad: z.string().min(2).max(60).optional().describe("Variedad de esos kilos, si no es la del albarán"),
    kg: z.number().min(0),
  });

  server.registerTool(
    "apuntar_albaran",
    {
      title: "Apuntar un albarán (un camión)",
      description:
        "Apunta en Producción un albarán de recolección: número, fecha, kilos NETOS, comprador y de qué variedad y parcela salieron. Si el camión salió de varias parcelas, pasa el reparto (los kilos de cada una; tienen que sumar los del albarán). Si viene de una sola, basta con «lugar». Actualiza solos los kilos de la campaña por finca, parcela y variedad, y los kg/ha y kg/árbol. No duplica: si ese número ya está apuntado con esa fecha, no lo guarda. Antes de llamarla, repite lo que vas a guardar y espera el sí.",
      inputSchema: {
        numero: z.string().min(1).max(40).describe("Número del albarán, tal como sale (p. ej. 012)"),
        fecha: fechaSchema.describe("Fecha del albarán (AAAA-MM-DD)"),
        kg: z.number().positive().describe("Kilos NETOS del albarán"),
        variedad: z.string().min(2).max(60).optional().describe("Variedad (si todo el camión es de una)"),
        comprador: z.string().max(120).optional(),
        lugar: z.string().max(80).optional().describe("Parcela o finca, si todo el camión salió de una"),
        reparto: z.array(lineaReparto).max(20).optional().describe("Si salió de varias parcelas o variedades: kilos de cada una"),
        notas: z.string().max(500).optional(),
        aunque_se_repita_el_numero: z
          .boolean()
          .default(false)
          .describe("true solo si ya hay otro albarán con ese número esta campaña (otra fecha) y te confirma que es distinto"),
      },
      annotations: ESCRITURA,
    },
    async (a) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      if (a.fecha > hoyISO()) return fallo("La fecha del albarán no puede ser de mañana en adelante.");
      if (a.lugar && a.reparto?.length) return fallo("Pasa «lugar» (una sola parcela) o «reparto» (varias), no los dos.");
      if (a.lugar && !a.variedad) return fallo("¿De qué variedad es el camión?");
      const r = await guardarAlbaran(supabase, {
        numero: a.numero,
        fecha: a.fecha,
        kg: a.kg,
        variedad: a.variedad,
        comprador: a.comprador,
        notas: a.notas,
        reparto: a.reparto?.length ? a.reparto : a.lugar ? [{ lugar: a.lugar, variedad: a.variedad, kg: a.kg }] : null,
        origen: ORIGEN,
        aunqueSeRepita: a.aunque_se_repita_el_numero,
      });
      if (!r.ok) return r.yaApuntado ? ok({ guardado: false, motivo: r.error, ya_apuntado: r.yaApuntado }) : fallo(r.error);
      const datos = await cargarCosecha(supabase);
      const t = totalesCampana(datos, r.campana);
      return ok({
        guardado: true,
        mensaje: r.repartido ? "Albarán apuntado y repartido." : "Albarán apuntado. Falta decir de qué parcela salió (repartir_albaran).",
        campana: r.campana,
        reparto: r.reparto.map((l) => ({
          variedad: l.variedad,
          kg: l.kg,
          sitio: l.parcela_id || l.zona_id ? "parcela" : (l.parcela ?? (l.finca_id ? "finca" : "sin parcela")),
        })),
        campana_hasta_hoy: { kg: t.kg, albaranes: t.albaranes, kg_sin_repartir: t.kgSinRepartir },
      });
    },
  );

  server.registerTool(
    "repartir_albaran",
    {
      title: "Repartir un albarán por parcelas",
      description:
        "Dice de qué parcela(s) y variedad salieron los kilos de un albarán ya apuntado (también los que se pasaron del diario y salen «sin repartir»). Sustituye el reparto que tuviera. Las líneas tienen que sumar los kilos del albarán. Si sabes el comprador y no estaba, pásalo también. Antes de llamarla, repite el reparto y espera el sí.",
      inputSchema: {
        numero: z.string().min(1).max(40),
        fecha: fechaSchema.optional().describe("Fecha del albarán, si hay varios con ese número"),
        variedad: z.string().min(2).max(60).optional().describe("Variedad para las líneas que no la digan"),
        comprador: z.string().max(120).optional().describe("Comprador, si el albarán no lo tenía"),
        reparto: z.array(lineaReparto).min(1).max(20),
      },
      annotations: ESCRITURA,
    },
    async (a) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { albaranes, error } = await buscarAlbaranes(supabase, a.numero, a.fecha);
      if (error) return fallo(`No se pudo buscar el albarán: ${error}`);
      if (!albaranes.length) return fallo(`No hay ningún albarán ${a.numero}${a.fecha ? ` del ${a.fecha}` : ""} apuntado.`);
      if (albaranes.length > 1)
        return fallo(`Hay varios albaranes ${a.numero}: ${albaranes.map((x) => `${x.fecha} (${x.kg} kg)`).join(", ")}. Dime la fecha.`);
      const r = await repartirAlbaran(supabase, albaranes[0], a.reparto, a.variedad);
      if (!r.ok) return fallo(r.error);
      if (a.comprador?.trim() && !albaranes[0].comprador)
        await supabase.from("cosecha_albaranes").update({ comprador: a.comprador.trim() }).eq("id", albaranes[0].id);
      return ok({ guardado: true, mensaje: `Albarán ${albaranes[0].numero} repartido.`, lineas: r.lineas.map((l) => ({ variedad: l.variedad, kg: l.kg })) });
    },
  );

  server.registerTool(
    "anular_albaran",
    {
      title: "Anular un albarán mal apuntado",
      description:
        "Anula un albarán que está mal (deja de contar en la cosecha; no se borra). Después se puede apuntar bien con apuntar_albaran. Antes de llamarla, confirma con él cuál es.",
      inputSchema: {
        numero: z.string().min(1).max(40),
        fecha: fechaSchema.optional().describe("Fecha del albarán, si hay varios con ese número"),
        motivo: z.string().max(200).optional(),
      },
      annotations: ESCRITURA,
    },
    async (a) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      const { albaranes, error } = await buscarAlbaranes(supabase, a.numero, a.fecha);
      if (error) return fallo(`No se pudo buscar el albarán: ${error}`);
      if (!albaranes.length) return fallo(`No hay ningún albarán ${a.numero}${a.fecha ? ` del ${a.fecha}` : ""} apuntado.`);
      if (albaranes.length > 1)
        return fallo(`Hay varios albaranes ${a.numero}: ${albaranes.map((x) => `${x.fecha} (${x.kg} kg)`).join(", ")}. Dime la fecha.`);
      const r = await anularAlbaran(supabase, albaranes[0].id, a.motivo);
      if (!r.ok) return fallo(`No se pudo anular: ${r.error}`);
      return ok({ anulado: true, mensaje: `Albarán ${albaranes[0].numero} del ${albaranes[0].fecha} anulado.` });
    },
  );

  server.registerTool(
    "apuntar_cosecha",
    {
      title: "Apuntar facturación (una venta, factura o liquidación)",
      description:
        "Apunta la facturación de UNA variedad en una campaña (una factura o la liquidación al terminar la recolección): importe SIN IVA y kilos liquidados, y si se sabe, comprador, fechas, lo cobrado y la parcela. Si esa variedad tiene albaranes, los kilos recolectados salen de ellos y aquí solo cuentan para el precio €/kg: no es apuntar los kilos otra vez. Los camiones van con apuntar_albaran, no aquí. Con desglose=true es el reparto por parcela de una venta (solo para campañas sin albaranes). Antes de llamarla, repite lo que vas a guardar y espera el sí.",
      inputSchema: {
        campana: z.string().regex(/^\d{4}\/\d{2}$/, "Formato 2025/26").describe("Campaña, como 2025/26"),
        variedad: z.string().min(2).max(60),
        kg: z.number().min(0).describe("Kilos liquidados o facturados"),
        importe_eur: z.number().min(0).optional().describe("Importe SIN IVA"),
        comprador: z.string().max(120).optional(),
        fecha_desde: fechaSchema.optional().describe("Inicio de la recolección"),
        fecha_hasta: fechaSchema.optional().describe("Fin de la recolección"),
        cobrado_eur: z.number().min(0).optional().describe("Lo cobrado hasta hoy, si lo dice"),
        lugar: z.string().max(80).optional().describe("Finca o parcela, si la dice"),
        superficie_ha: z.number().min(0).max(1000).optional().describe("Hectáreas de esa parcela (en el reparto)"),
        desglose: z.boolean().default(false).describe("true si es el reparto por parcela de una venta ya apuntada"),
        notas: z.string().max(500).optional(),
      },
      annotations: ESCRITURA,
    },
    async (a) => {
      const p = sinPermiso(ctx);
      if (p) return p;
      if (a.fecha_desde && a.fecha_hasta && a.fecha_hasta < a.fecha_desde)
        return fallo("La fecha final va antes que la inicial.");
      const { sitio, error: errorSitio } = await resolverSitio(supabase, a.lugar);
      if (errorSitio) return fallo(errorSitio);
      const { finca_id: fincaId, zona_id: zonaId, parcela_id: parcelaId, parcela } = sitio;
      if (a.desglose && !parcelaId && !zonaId && !fincaId && !parcela) return fallo("Para el reparto por parcela, di de qué parcela es.");
      const { data, error } = await supabase
        .from("cosecha")
        .insert({
          campana: a.campana,
          nivel: a.desglose ? "parcela" : "variedad",
          variedad: a.variedad,
          finca_id: fincaId,
          zona_id: zonaId,
          parcela_id: parcelaId,
          parcela,
          superficie_ha: a.superficie_ha ?? null,
          kg: a.kg,
          importe_eur: a.importe_eur ?? null,
          precio_eur_kg: a.importe_eur != null && a.kg > 0 ? Math.round((a.importe_eur / a.kg) * 1e6) / 1e6 : null,
          comprador: a.comprador ?? null,
          fecha_desde: a.fecha_desde ?? null,
          fecha_hasta: a.fecha_hasta ?? null,
          cobrado_eur: a.cobrado_eur ?? null,
          notas: a.notas ?? null,
          origen: ORIGEN,
        })
        .select("id")
        .single();
      if (error) return fallo(`No se pudo guardar: ${error.message}`);
      return ok({
        guardado: true,
        id: data.id,
        mensaje: a.desglose ? "Reparto por parcela apuntado." : "Venta apuntada en la cosecha.",
        donde: parcelaId || zonaId ? "en su parcela" : parcela ? `parcela «${parcela}»` : fincaId ? "en su finca" : "sin parcela",
      });
    },
  );
}
