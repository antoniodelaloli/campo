import { Suspense } from "react";
import Link from "next/link";
import { Marco } from "@/components/Marco";
import { CabeceraSeccion, Cargando, Chip, ChipFinca, Panel } from "@/components/ui";
import { obtenerContexto } from "@/lib/sesion";
import { fechaLarga, hoyISO } from "@/lib/texto";
import { cargarFincas } from "@/lib/datos";
import { cargarAlbum, indiceAlbum, semanaISO, semanasDelAnio as numeroDeSemanas, textoSemana, type PostAlbum } from "@/lib/album";
import { SubirFotos } from "./SubirFotos";
import { anularPost, cambiarTextoPost } from "./actions";

// Álbum de la finca (versión sencilla): fotos con su texto, como un post de
// Instagram, en carpetas por año y semana del calendario (de lunes a domingo,
// 52 o 53 por año). Se abre en el año actual.
// Con ?semana=N se ve esa semana en todos los años, para comparar.

export const instant = false;

export default function AlbumPage({ searchParams }: PageProps<"/album">) {
  return (
    <Marco>
      <Suspense fallback={<Cargando />}>
        <Album searchParams={searchParams} />
      </Suspense>
    </Marco>
  );
}

function Publicacion({ p, puedeEditar, conAnio }: { p: PostAlbum; puedeEditar: boolean; conAnio?: boolean }) {
  const una = p.fotos.length === 1;
  return (
    <article className="panel flex flex-col gap-2 p-2.5">
      <div
        className={`grid gap-1 ${una ? "grid-cols-1" : p.fotos.length >= 5 ? "grid-cols-3" : "grid-cols-2"}`}
        aria-label={`${p.fotos.length} ${una ? "foto" : "fotos"}`}
      >
        {p.fotos.map((f) =>
          f.url ? (
            <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="block border-2 border-tinta bg-[#ece0c0]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={(una ? f.url : f.urlMini) ?? f.url}
                alt={p.texto ?? "Foto de la finca"}
                loading="lazy"
                width={f.ancho ?? undefined}
                height={f.alto ?? undefined}
                className={`w-full object-cover ${una ? "max-h-[70vh]" : "aspect-square"}`}
              />
            </a>
          ) : (
            <div key={f.id} className="flex aspect-square items-center justify-center border-2 border-tinta bg-[#ece0c0] text-xs">
              no se puede abrir
            </div>
          ),
        )}
      </div>
      {p.texto && <p className="whitespace-pre-line text-[15px] leading-snug">{p.texto}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-tinta-suave">
        <span>
          {fechaLarga(p.fecha)}
          {conAnio && ` de ${p.anio}`}
        </span>
        {p.zona && <Chip tono="verde">{p.zona}</Chip>}
        {p.finca && <ChipFinca nombre={p.finca} />}
      </div>
      {puedeEditar && (
        <details className="text-[13px]">
          <summary className="cursor-pointer text-tinta-suave">Editar</summary>
          <div className="mt-2 flex flex-col gap-2">
            <form action={cambiarTextoPost} className="flex flex-col gap-1.5">
              <input type="hidden" name="id" value={p.id} />
              <label className="sr-only" htmlFor={`texto-${p.id}`}>
                Texto
              </label>
              <textarea id={`texto-${p.id}`} name="texto" rows={2} maxLength={2000} defaultValue={p.texto ?? ""} className="campo" />
              <button type="submit" className="boton self-start px-2 py-1 text-[13px]">
                Guardar texto
              </button>
            </form>
            <form action={anularPost}>
              <input type="hidden" name="id" value={p.id} />
              <button type="submit" className="pestana px-2 py-1 text-[13px]">
                Quitar del álbum
              </button>
            </form>
          </div>
        </details>
      )}
    </article>
  );
}

async function Album({ searchParams }: { searchParams: PageProps<"/album">["searchParams"] }) {
  const { supabase, puedeEditar } = await obtenerContexto();
  const sp = await searchParams;
  const hoy = hoyISO();
  const { anio: anioActual, semana: semanaActual } = semanaISO(hoy);
  const semanaPedida = Number(sp.semana);
  const comparar = Number.isInteger(semanaPedida) && semanaPedida >= 1 && semanaPedida <= 53 ? semanaPedida : null;
  const anioPedido = Number(sp.anio);

  const { porAnio, error: errorIndice } = await indiceAlbum(supabase);
  const anios = [...new Set([anioActual, ...porAnio.keys()])].sort((a, b) => b - a);
  const anio = Number.isInteger(anioPedido) && anios.includes(anioPedido) ? anioPedido : anioActual;

  const [{ posts, error }, { fincas }, zonasR] = await Promise.all([
    cargarAlbum(supabase, comparar ? { semana: comparar } : { anio }),
    puedeEditar ? cargarFincas(supabase) : Promise.resolve({ fincas: [] as { id: string; nombre: string }[] }),
    puedeEditar
      ? supabase.from("zonas").select("id, nombre, finca_id").eq("activa", true).order("nombre")
      : Promise.resolve({ data: [] as { id: string; nombre: string; finca_id: string }[] }),
  ]);
  const nombreFinca = new Map(fincas.map((f) => [f.id, f.nombre]));
  const zonas = ((zonasR.data ?? []) as { id: string; nombre: string; finca_id: string }[]).map((z) => ({
    ...z,
    finca: nombreFinca.get(z.finca_id) ?? "",
  }));

  // Agrupar: por semana (vista del año) o por año (vista de una semana)
  const grupos = new Map<number, PostAlbum[]>();
  for (const p of posts) {
    const k = comparar ? p.anio : p.semana;
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  const claves = [...grupos.keys()].sort((a, b) => b - a);
  const semanasDelAnio = porAnio.get(anio) ?? new Map<number, number>();
  const totalAnio = [...semanasDelAnio.values()].reduce((s, n) => s + n, 0);
  const otrosAnios = (semana: number) =>
    [...porAnio.entries()].filter(([a, s]) => a !== anio && s.has(semana)).map(([a]) => a).sort((a, b) => b - a);

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-5">
      <CabeceraSeccion
        titulo="Álbum"
        subtitulo={comparar ? `Semana ${comparar} de todos los años` : `Fotos de la finca · ${anio}`}
        volver={comparar ? `/album?anio=${anio}#semana-${comparar}` : "/"}
      >
        <nav aria-label="Año" className="flex flex-wrap gap-1.5">
          {anios.map((a) => (
            <Link
              key={a}
              href={`/album?anio=${a}`}
              aria-current={!comparar && a === anio ? "page" : undefined}
              className="pestana whitespace-nowrap"
            >
              📁 {a}
            </Link>
          ))}
        </nav>
      </CabeceraSeccion>

      {(error || errorIndice) && (
        <p className="rounded-[3px] border-2 border-alerta bg-[#fdebd0] px-3 py-2 text-[13px]">
          <b>No se pudo leer el álbum.</b> {error ?? errorIndice}
        </p>
      )}

      {!comparar && (
        <Panel titulo={`Semanas de ${anio}`} extra={totalAnio ? `${totalAnio} publicaciones` : "todavía sin fotos"}>
          <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(13, minmax(0, 1fr))" }}>
            {Array.from({ length: numeroDeSemanas(anio) }, (_, i) => i + 1).map((s) => {
              const n = semanasDelAnio.get(s) ?? 0;
              const ahora = anio === anioActual && s === semanaActual;
              const futura = anio > anioActual || (anio === anioActual && s > semanaActual);
              const clase = `flex aspect-square items-center justify-center rounded-[2px] border-2 text-[11px] font-bold sm:text-[13px] ${
                n ? "border-tinta bg-hoja text-white" : futura ? "border-borde-papel text-borde-papel" : "border-borde-papel text-tinta-suave"
              } ${ahora ? "ring-2 ring-aviso ring-offset-1" : ""}`;
              return n ? (
                <a key={s} href={`#semana-${s}`} className={clase} title={`Semana ${s} · ${textoSemana(anio, s)} · ${n}`}>
                  {s}
                </a>
              ) : (
                <span key={s} className={clase} title={`Semana ${s} · ${textoSemana(anio, s)}`}>
                  {s}
                </span>
              );
            })}
          </div>
          <p className="text-xs text-tinta-suave">
            Semanas de lunes a domingo; en verde, las que tienen fotos. {anio === anioActual && `Ahora estamos en la semana ${semanaActual} (${textoSemana(anio, semanaActual)}).`}
          </p>
        </Panel>
      )}

      {puedeEditar && !comparar && (
        <Panel titulo="Subir fotos">
          <details open={totalAnio === 0}>
            <summary className="cursor-pointer text-sm font-bold">＋ Nueva publicación</summary>
            <div className="mt-3">
              <SubirFotos hoy={hoy} fincas={fincas} zonas={zonas} />
            </div>
          </details>
        </Panel>
      )}

      {claves.length === 0 && !error && (
        <p className="text-sm text-tinta-suave">
          {comparar ? `Ningún año tiene fotos de la semana ${comparar}.` : `Todavía no hay fotos de ${anio}.`}
        </p>
      )}

      {claves.map((k) => {
        const semana = comparar ?? k;
        const anioGrupo = comparar ? k : anio;
        const otros = comparar ? [] : otrosAnios(k);
        return (
          <section key={k} id={comparar ? `anio-${k}` : `semana-${k}`} className="flex scroll-mt-4 flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-4 border-borde-papel pb-1">
              <h2 className="titulo-pixel text-[22px]">
                {comparar ? `${k}` : `Semana ${k}`}{" "}
                <span className="text-[15px] font-normal text-tinta-suave">· {textoSemana(anioGrupo, semana)}</span>
              </h2>
              {!comparar && otros.length > 0 && (
                <Link href={`/album?semana=${k}&anio=${anio}`} className="text-[13px] font-bold underline">
                  Comparar con {otros.join(", ")}
                </Link>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {grupos.get(k)!.map((p) => (
                <Publicacion key={p.id} p={p} puedeEditar={puedeEditar} conAnio={!!comparar} />
              ))}
            </div>
          </section>
        );
      })}
    </main>
  );
}
