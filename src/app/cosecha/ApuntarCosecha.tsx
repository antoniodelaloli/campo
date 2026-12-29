"use client";

import { useActionState, useState } from "react";
import { apuntarCosecha, type EstadoFormCosecha } from "./actions";

const inicial: EstadoFormCosecha = { ok: false, mensaje: null };

type Opcion = { id: string; nombre: string };
/** Parcela agrícola («p:<id>») o, si no hay parcelas, zona («z:<id>»). */
export type OpcionLugar = { valor: string; nombre: string; finca_id: string; finca: string };

/** «Apuntar una venta»: lo de una factura o una liquidación, sin IVA. */
export function ApuntarCosecha({
  campana,
  campanas,
  variedades,
  fincas,
  lugares,
}: {
  campana: string;
  campanas: string[];
  variedades: string[];
  fincas: Opcion[];
  lugares: OpcionLugar[];
}) {
  const [estado, accion, pendiente] = useActionState(apuntarCosecha, inicial);
  const [desglose, setDesglose] = useState(false);
  const [zona, setZona] = useState("");
  const fincaDeZona = lugares.find((l) => l.valor === zona)?.finca_id ?? "";

  return (
    <form key={estado.guardadoEn ?? 0} action={accion} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-bold">
          Campaña
          <input name="campana" defaultValue={campana} list="campanas-cosecha" required pattern="\d{4}/\d{2}" className="campo" />
          <datalist id="campanas-cosecha">
            {campanas.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Variedad
          <input name="variedad" list="variedades-cosecha" required minLength={2} placeholder="Navelina" className="campo" />
          <datalist id="variedades-cosecha">
            {variedades.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Kilos
          <input name="kg" inputMode="decimal" required placeholder="24.460" className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Importe sin IVA (€)
          <input name="importe" inputMode="decimal" placeholder="14.186,80" className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Comprador
          <input name="comprador" maxLength={120} className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Cobrado hasta hoy (€)
          <input name="cobrado" inputMode="decimal" placeholder="déjalo vacío si no lo sabes" className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Recolección: desde
          <input name="desde" type="date" className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          hasta
          <input name="hasta" type="date" className="campo" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          Parcela (si se sabe)
          <select name="lugar" className="campo" value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Sin parcela concreta</option>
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
            <select name="finca" className="campo" defaultValue="">
              <option value="">Varias o sin decir</option>
              {fincas.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="desglose"
          value="si"
          checked={desglose}
          onChange={(e) => setDesglose(e.target.checked)}
          className="mt-1 h-4 w-4"
        />
        <span>
          <b>Es el reparto por parcela</b> de una venta que ya está apuntada (no se suma otra vez en el total; sirve
          para los kilos por hectárea y por árbol).
        </span>
      </label>

      {desglose && (
        <div className="grid gap-3 sm:grid-cols-2">
          {!zona && (
            <label className="flex flex-col gap-1 text-sm font-bold">
              Nombre de la parcela
              <input name="parcela" maxLength={80} className="campo" />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-bold">
            Hectáreas de esa parcela
            <input name="superficie" inputMode="decimal" placeholder="3,07" className="campo" />
          </label>
        </div>
      )}

      <label className="flex flex-col gap-1 text-sm font-bold">
        Notas
        <input name="notas" maxLength={500} placeholder="nº de factura, calibres, lo que quieras" className="campo" />
      </label>

      <button type="submit" className="boton self-start" disabled={pendiente}>
        {pendiente ? "Guardando…" : "Apuntar"}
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
