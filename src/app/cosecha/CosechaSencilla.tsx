import type { ReactNode } from "react";
import Link from "next/link";
import { CabeceraSeccion, Chip, ChipFinca, Dato, Panel, PorConfirmar } from "@/components/ui";
import { obtenerContexto } from "@/lib/sesion";
import { fechaCorta, formatoNumero, hoyISO } from "@/lib/texto";
import {
  campanaAnterior,
  campanaDeFecha,
  cargarCosecha,
  comparativa,
  listaCampanas,
  porParcela,
  porVariedad,
  totalesCampana,
  variacion,
  type Variacion,
} from "@/lib/cosecha-tabla";
import { ApuntarCosecha } from "./ApuntarCosecha";
import { anularCosecha, apuntarCobro } from "./actions";

// Cosecha de la versión sencilla: producción y facturación (sin IVA) por campaña,
// variedad y parcela, con comparativas entre campañas. Sale de la tabla «cosecha».

const kg = (n: number | null) => (n == null ? "—" : `${formatoNumero(n)} kg`);
const eur = (n: number | null, d = 2) => (n == null ? "—" : `${formatoNumero(n, d)} €`);
const precio = (n: number | null) => (n == null ? "—" : `${formatoNumero(n, 3)} €/kg`);
const kgHa = (n: number | null) => (n == null ? "—" : `${formatoNumero(n)} kg/ha`);
const kgArbol = (n: number | null) => (n == null ? "—" : `${formatoNumero(n, 1)} kg/árbol`);

const COLORES = ["#e8891c", "#f2b134", "#e2603a", "#d4a20a", "#c2410c", "#f59e7b", "#a16207", "#fb923c"];

/** «+12,3 %» en verde o «−8,1 %» en rojo, con la diferencia absoluta al lado si se pide. */
function Cambio({ v, unidad, decimales = 0 }: { v: Variacion; unidad?: (n: number) => string; decimales?: number }) {
  if (!v) return null;
  const sube = v.abs >= 0;
  const signo = sube ? "+" : "−";
  const abs = unidad ? unidad(Math.abs(v.abs)) : formatoNumero(Math.abs(v.abs), decimales);
  return (
    <span className={`whitespace-nowrap font-bold ${sube ? "text-hoja-oscura" : "text-[#9a2412]"}`}>
      {sube ? "▲" : "▼"} {signo}
      {abs}
      {v.pct != null && ` (${signo}${formatoNumero(Math.abs(v.pct), 1)} %)`}
    </span>
  );
}

function Pestanas({ campanas, actual, enCurso }: { campanas: string[]; actual: string; enCurso: string }) {
  return (
    <nav aria-label="Campaña" className="flex flex-wrap gap-1.5">
      {campanas.map((c) => (
        <Link
          key={c}
          href={`/cosecha?campana=${c.replace("/", "-")}`}
          aria-current={actual === c ? "page" : undefined}
          className={`pestana gap-1.5 whitespace-nowrap ${c === enCurso ? "ring-2 ring-hoja ring-offset-1" : ""}`}
        >
          {c === enCurso && <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-hoja" />}
          {c}
          {c === enCurso && (
            <span className="bg-hoja px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none text-white">en curso</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

function Ficha({ k, v, s, cambio }: { k: string; v: string; s?: string; cambio?: ReactNode }) {
  return (
    <div className="panel flex flex-col gap-1 px-4 py-3.5">
      <span className="text-[13px] font-bold text-tinta-suave">{k}</span>
      <span className="titulo-pixel text-[26px] sm:text-[28px]">{v}</span>
      {cambio && <span className="text-[13px]">{cambio}</span>}
      {s && <span className="text-[13px] text-tinta-suave">{s}</span>}
    </div>
  );
}

export async function CosechaSencilla({ campanaPedida }: { campanaPedida: string | undefined }) {
  const { supabase, puedeEditar } = await obtenerContexto();
  const hoy = hoyISO();
  const { filas, zonas, fincas, error } = await cargarCosecha(supabase);
  const campanas = listaCampanas(filas, hoy);
  const enCurso = campanaDeFecha(hoy);
  const conDatos = campanas.filter((c) => filas.some((f) => f.campana === c));
  const pedida = campanaPedida?.replace("-", "/");
  const campana = pedida && campanas.includes(pedida) ? pedida : (conDatos[0] ?? enCurso);
  const anterior = campanaAnterior(campana);

  const t = totalesCampana(filas, campana);
  const ta = filas.some((f) => f.campana === anterior) ? totalesCampana(filas, anterior) : null;
  const variedades = porVariedad(filas, campana);
  const parcelas = porParcela(filas, campana, zonas, fincas);
  const comp = comparativa(filas, campanas);
  const maxKg = Math.max(1, ...variedades.map((v) => Math.max(v.kg, v.anterior?.kg ?? 0)));
  const apuntes = filas.filter((f) => f.campana === campana);
  const nombreFinca = new Map(fincas.map((f) => [f.id, f.nombre]));
  const nombreZona = new Map(zonas.map((z) => [z.id, z.nombre]));
  const color = new Map(comp.lineas.map((l, i) => [l.variedad.toLowerCase(), COLORES[i % COLORES.length]]));
  const colorDe = (v: string) => color.get(v.toLowerCase()) ?? COLORES[0];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
      <CabeceraSeccion titulo="Cosecha" subtitulo={`Campaña ${campana} · producción y facturación sin IVA`}>
        <Pestanas campanas={campanas} actual={campana} enCurso={enCurso} />
      </CabeceraSeccion>

      {error && (
        <p className="rounded-[3px] border-2 border-alerta bg-[#fdebd0] px-3 py-2 text-[13px]">
          <b>No se pudo leer la cosecha.</b> {error}
        </p>
      )}

      {t.apuntes === 0 ? (
        <Panel titulo={`Campaña ${campana}`}>
          <p className="text-sm">
            Todavía no hay nada apuntado de esta campaña. Apúntalo abajo o díselo al asistente («apunta que se han
            vendido 20.000 kg de navelinas a 0,40 €/kg»).
          </p>
        </Panel>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Ficha
              k="Kilos vendidos"
              v={kg(t.kg)}
              cambio={ta && <Cambio v={variacion(t.kg, ta.kg)} unidad={(n) => ` ${formatoNumero(n)} kg`} />}
              s={ta ? `frente a ${kg(ta.kg)} en ${anterior}` : undefined}
            />
            <Ficha
              k="Facturado sin IVA"
              v={eur(t.importe, 0)}
              cambio={ta && <Cambio v={variacion(t.importe, ta.importe)} unidad={(n) => ` ${formatoNumero(n, 0)} €`} />}
              s={ta ? `frente a ${eur(ta.importe, 0)} en ${anterior}` : undefined}
            />
            <Ficha
              k="Precio medio"
              v={precio(t.precio)}
              cambio={ta && <Cambio v={variacion(t.precio, ta.precio)} unidad={(n) => ` ${formatoNumero(n, 3)} €`} />}
              s={ta ? `frente a ${precio(ta.precio)} en ${anterior}` : undefined}
            />
            <Ficha
              k="Rendimiento"
              v={kgHa(t.kgHa)}
              cambio={ta && <Cambio v={variacion(t.kgHa, ta.kgHa)} unidad={(n) => ` ${formatoNumero(n)} kg/ha`} />}
              s={t.superficie != null ? `sobre ${formatoNumero(t.superficie, 2)} ha en producción` : "faltan las hectáreas de alguna variedad"}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr] lg:items-start">
            <Panel titulo="Por variedad" extra={ta ? `barra fina: ${anterior}` : undefined}>
              {variedades.map((v) => (
                <div key={v.clave} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-[15px]">
                    <b className="flex items-center gap-1.5">
                      <span className="h-3.5 w-3.5 border-2 border-tinta" style={{ background: colorDe(v.variedad) }} />
                      {v.variedad}
                    </b>
                    <span>
                      {kg(v.kg)} · {eur(v.importe)}
                    </span>
                  </div>
                  <div
                    className="h-7 border-[3px] border-tinta"
                    style={{ width: `${Math.max(2, (v.kg / maxKg) * 100)}%`, background: colorDe(v.variedad) }}
                    role="img"
                    aria-label={`${v.variedad}: ${kg(v.kg)}`}
                  />
                  {v.anterior && (
                    <div
                      className="h-2.5 border-2 border-tinta bg-[#ece0c0]"
                      style={{ width: `${Math.max(2, (v.anterior.kg / maxKg) * 100)}%` }}
                      role="img"
                      aria-label={`${anterior}: ${kg(v.anterior.kg)}`}
                    />
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-tinta-suave">
                    <span>{precio(v.precio)}</span>
                    {v.kgHa != null && <span>{kgHa(v.kgHa)}</span>}
                    {v.kgArbol != null && <span>{kgArbol(v.kgArbol)}</span>}
                    {v.compradores.length > 0 && <span>Comprador: {v.compradores.join(", ")}</span>}
                  </div>
                  {v.anterior && (
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
                      <span className="text-tinta-suave">vs {anterior}:</span>
                      <span>
                        kilos <Cambio v={variacion(v.kg, v.anterior.kg)} />
                      </span>
                      <span>
                        € <Cambio v={variacion(v.importe, v.anterior.importe)} decimales={0} />
                      </span>
                      <span>
                        €/kg <Cambio v={variacion(v.precio, v.anterior.precio)} unidad={(n) => formatoNumero(n, 3)} />
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </Panel>

            <div className="flex flex-col gap-5">
              <Panel titulo="Cobros">
                <Dato k="Facturado" v={eur(t.importe)} />
                <Dato k="Cobrado" v={t.cobrado == null ? <PorConfirmar>sin apuntar</PorConfirmar> : eur(t.cobrado)} />
                <Dato
                  k="Pendiente de cobro"
                  v={t.pendiente == null ? <PorConfirmar>sin apuntar</PorConfirmar> : eur(t.pendiente)}
                />
                {t.sinDatoCobro > 0 && (
                  <p className="text-[13px] text-tinta-suave">
                    {t.sinDatoCobro === 1 ? "1 venta no dice" : `${t.sinDatoCobro} ventas no dicen`} si está cobrada.
                    {puedeEditar && " Apúntalo en la lista de abajo."}
                  </p>
                )}
                <Dato k="Compradores" v={t.compradores.length ? t.compradores.join(", ") : <PorConfirmar>sin apuntar</PorConfirmar>} />
                <Dato
                  k="Recolección"
                  v={
                    t.desde ? (
                      `${fechaCorta(t.desde)}${t.hasta && t.hasta !== t.desde ? ` – ${fechaCorta(t.hasta)}` : ""}`
                    ) : (
                      <PorConfirmar>sin fechas</PorConfirmar>
                    )
                  }
                />
              </Panel>

              {comp.campanas.length > 1 && (
                <Panel titulo="Campañas">
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="border-b-2 border-tinta text-left">
                          <th className="py-1 pr-2">Variedad</th>
                          {comp.campanas.map((c) => (
                            <th key={c} className="py-1 pl-2 text-right">
                              {c}
                            </th>
                          ))}
                          <th className="py-1 pl-2 text-right">Cambio</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...comp.lineas, { variedad: "Total", celdas: comp.total }].map((l) => {
                          const ult = l.celdas.at(-1);
                          const pen = l.celdas.at(-2);
                          const total = l.variedad === "Total";
                          return (
                            <tr key={l.variedad} className={total ? "border-t-2 border-tinta font-bold" : "border-b border-dotted border-borde-papel"}>
                              <td className="py-1 pr-2">{l.variedad}</td>
                              {l.celdas.map((c, i) => (
                                <td key={i} className="py-1 pl-2 text-right align-top">
                                  {c ? (
                                    <>
                                      <div>{formatoNumero(c.kg)} kg</div>
                                      <div className="text-tinta-suave">{eur(c.importe, 0)}</div>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              ))}
                              <td className="py-1 pl-2 text-right align-top">
                                {ult && pen ? (
                                  <>
                                    <div>
                                      <Cambio v={variacion(ult.kg, pen.kg)} unidad={() => ""} />
                                    </div>
                                    <div>
                                      <Cambio v={variacion(ult.importe, pen.importe)} unidad={() => ""} />
                                    </div>
                                  </>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-tinta-suave">
                    Arriba kilos, debajo euros sin IVA. El cambio es de {comp.campanas.at(-2)} a {comp.campanas.at(-1)}.
                  </p>
                </Panel>
              )}
            </div>
          </div>

          <Panel titulo="Por parcela" extra={parcelas.length ? `${parcelas.length} parcelas` : undefined}>
            {parcelas.length === 0 ? (
              <p className="text-sm text-tinta-suave">Esta campaña no tiene el reparto por parcela.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead>
                    <tr className="border-b-2 border-tinta text-left">
                      <th className="py-1 pr-2">Parcela</th>
                      <th className="py-1 pr-2">Variedad</th>
                      <th className="py-1 pl-2 text-right">Kilos</th>
                      <th className="py-1 pl-2 text-right">ha</th>
                      <th className="py-1 pl-2 text-right">kg/ha</th>
                      <th className="py-1 pl-2 text-right">kg/árbol</th>
                      <th className="py-1 pl-2 text-right">€ sin IVA</th>
                      <th className="py-1 pl-2 text-right">vs {anterior}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parcelas.map((p) => (
                      <tr key={p.clave} className="border-b border-dotted border-borde-papel">
                        <td className="py-1.5 pr-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <b>{p.parcela}</b>
                            {p.finca && <ChipFinca nombre={p.finca} />}
                          </div>
                          {p.trozos > 1 && <div className="text-tinta-suave">{p.trozos} trozos sumados</div>}
                        </td>
                        <td className="py-1.5 pr-2">{p.variedad}</td>
                        <td className="py-1.5 pl-2 text-right">{formatoNumero(p.kg)}</td>
                        <td className="py-1.5 pl-2 text-right">{p.superficie == null ? "—" : formatoNumero(p.superficie, 2)}</td>
                        <td className="py-1.5 pl-2 text-right">{p.kgHa == null ? "—" : formatoNumero(p.kgHa)}</td>
                        <td className="py-1.5 pl-2 text-right">{p.kgArbol == null ? "—" : formatoNumero(p.kgArbol, 1)}</td>
                        <td className="py-1.5 pl-2 text-right">{p.importe == null ? "—" : formatoNumero(p.importe, 2)}</td>
                        <td className="py-1.5 pl-2 text-right">
                          {p.anteriorKg == null ? "—" : <Cambio v={variacion(p.kg, p.anteriorKg)} unidad={() => ""} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-tinta-suave">
              kg/árbol solo donde se sabe cuántos árboles hay. Las parcelas sin reparto apuntado no salen aquí.
            </p>
          </Panel>
        </>
      )}

      {puedeEditar && (
        <Panel titulo="Apuntar una venta">
          <p className="text-[13px] text-tinta-suave">
            Una factura o una liquidación: variedad, kilos e importe sin IVA. Lo demás, si se sabe.
          </p>
          <ApuntarCosecha
            campana={campana}
            campanas={campanas}
            variedades={comp.lineas.map((l) => l.variedad)}
            fincas={fincas}
            zonas={zonas.map((z) => ({ id: z.id, nombre: z.nombre, finca_id: z.finca_id, finca: nombreFinca.get(z.finca_id) ?? "" }))}
          />
        </Panel>
      )}

      {apuntes.length > 0 && (
        <Panel titulo="Apuntes de la campaña" extra={apuntes.length}>
          <details>
            <summary className="cursor-pointer text-sm font-bold">Ver la lista (para corregir o apuntar cobros)</summary>
            <ul className="mt-3 flex flex-col gap-2">
              {apuntes.map((a) => (
                <li key={a.id} className="flex flex-col gap-1.5 border-b-2 border-dotted border-borde-papel pb-2 text-[13px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <b>{a.variedad}</b>
                    <Chip tono={a.nivel === "parcela" ? "azul" : "ambar"}>{a.nivel === "parcela" ? "reparto" : "venta"}</Chip>
                    {(a.zona_id || a.parcela) && <span>{(a.zona_id && nombreZona.get(a.zona_id)) || a.parcela}</span>}
                    {a.finca_id && <ChipFinca nombre={nombreFinca.get(a.finca_id)} />}
                    <span>· {kg(a.kg)}</span>
                    {a.importe_eur != null && <span>· {eur(a.importe_eur)}</span>}
                    {a.comprador && <span>· {a.comprador}</span>}
                    {a.cobrado_eur != null && <span>· cobrado {eur(a.cobrado_eur)}</span>}
                  </div>
                  {a.notas && <p className="text-tinta-suave">{a.notas}</p>}
                  {puedeEditar && (
                    <div className="flex flex-wrap gap-2">
                      {a.nivel === "variedad" && a.importe_eur != null && (
                        <form action={apuntarCobro} className="flex items-center gap-1.5">
                          <input type="hidden" name="id" value={a.id} />
                          <label className="sr-only" htmlFor={`cobro-${a.id}`}>
                            Cobrado
                          </label>
                          <input
                            id={`cobro-${a.id}`}
                            name="cobrado"
                            inputMode="decimal"
                            placeholder="cobrado €"
                            defaultValue={a.cobrado_eur ?? ""}
                            className="campo w-28 py-1"
                          />
                          <button type="submit" className="boton px-2 py-1 text-[13px]">
                            Guardar cobro
                          </button>
                        </form>
                      )}
                      <form action={anularCosecha}>
                        <input type="hidden" name="id" value={a.id} />
                        <button type="submit" className="pestana px-2 py-1 text-[13px]">
                          Anular
                        </button>
                      </form>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </Panel>
      )}
    </main>
  );
}
