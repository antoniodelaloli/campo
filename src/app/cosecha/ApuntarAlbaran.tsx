"use client";

import { useActionState, useState } from "react";
import { apuntarAlbaranWeb, type EstadoFormCosecha } from "./actions";

const inicial: EstadoFormCosecha = { ok: false, mensaje: null };

type Opcion = { id: string; nombre: string };
/** Parcela agrícola («p:<id>») o, si no hay parcelas, zona («z:<id>»). */
export type OpcionLugar = { valor: string; nombre: string; finca_id: string; finca: string };

/** «Apuntar un albarán»: un camión de una parcela. Los repartos entre varias parcelas, desde el asistente. */
export function ApuntarAlbaran({
  hoy,
  variedades,
  compradores,
  fincas,
  lugares,
}: {
  hoy: string;
  variedades: string[];
  compradores: string[];
  fincas: Opcion[];
  lugares: OpcionLugar[];
}) {
  const [estado, accion, pendiente] = useActionState(apuntarAlbaranWeb, inicial);
  const v = estado.ok ? {} : (estado.valores ?? {});
  const [zona, setZona] = useState(v?.lugar ?? "");
  const fincaDeZona = lugares.find((l) => l.valor === zona)?.finca_id ?? "";
  const repetido = !estado.ok && /Si es otro distinto/.test(estado.mensaje ?? "");

  return (
    <form key={estado.guardadoEn ?? estado.intento ?? 0} action={accion} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-bold">
          Nº de albarán
          <input name="numero" required maxLength={40} placeholder="016" defaultValue={v.numero} className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Fecha
          <input name="fecha" type="date" required max={hoy} defaultValue={v.fecha || hoy} className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Kilos netos
          <input name="kg" inputMode="decimal" required placeholder="23.120" defaultValue={v.kg} className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Variedad
          <input name="variedad" list="variedades-albaran" required minLength={2} placeholder="Navelina" defaultValue={v.variedad} className="campo" />
          <datalist id="variedades-albaran">
            {variedades.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Parcela
          <select name="lugar" className="campo" value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Sin decir / varias</option>
            {lugares.map((l) => (
              <option key={l.valor} value={l.valor}>
                {l.nombre} · {l.finca}
              </option>
            ))}
          </select>
        </label>
        {zona ? (
          <input type="hidden" name="finca" value={fincaDeZona} />
        ) : (
          <label className="flex flex-col gap-1 text-sm font-bold">
            Finca
            <select name="finca" className="campo" defaultValue={v.finca ?? ""}>
              <option value="">Sin decir</option>
              {fincas.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-bold">
          Comprador
          <input name="comprador" list="compradores-albaran" maxLength={120} defaultValue={v.comprador} className="campo" />
          <datalist id="compradores-albaran">
            {compradores.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold sm:col-span-2">
          Notas
          <input name="notas" maxLength={500} placeholder="calibres, destrío, matrícula…" defaultValue={v.notas} className="campo" />
        </label>
      </div>
      {repetido && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="aunque" value="si" className="mt-1 h-4 w-4" />
          <span>Es otro albarán distinto con el mismo número: apúntalo igualmente.</span>
        </label>
      )}
      <button type="submit" className="boton self-start" disabled={pendiente}>
        {pendiente ? "Guardando…" : "Apuntar albarán"}
      </button>
      {estado.mensaje && (
        <p
          role={estado.ok ? "status" : "alert"}
          className={`text-sm font-semibold ${estado.ok ? "text-hoja-oscura" : "text-[#7d1a10]"}`}
        >
          {estado.mensaje}
        </p>
      )}
    </form>
  );
}
