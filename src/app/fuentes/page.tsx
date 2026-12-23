import { readFile } from "node:fs/promises";
import path from "node:path";

import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import type { WorldInfo } from "@/lib/world/info";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "De dónde salen los datos",
  description:
    "Las fuentes de datos abiertos con las que está reconstruida la ciudad, y qué partes son una recreación.",
};

/** What isn't in any source and has been worked out or drawn. */
const RECREATED = [
  "Las fachadas: cada muro y cada portal están en su sitio, y donde hay fotografía del Catastro el color, el material, los balcones y las rejas son los que se ven en ella. El reparto exacto de las ventanas no es una copia. Donde no hay fotografía, todo se deduce del año, el uso y la foto aérea.",
  "La especie de casi todos los árboles y la posición de buena parte de las farolas y de los coches aparcados.",
  "Los monumentos principales, modelados a mano sobre su planta real.",
  "Lo que hay en las azoteas, los peatones y el tráfico. Los autobuses siguen el horario oficial, no su posición en directo.",
];

const number = (value: number): string => value.toLocaleString("es-ES");

export default async function SourcesPage() {
  const file = await readFile(path.join(process.cwd(), "public/world/world.json"), "utf8");
  const { sources, counts, built } = JSON.parse(file) as WorldInfo;
  const date = new Date(`${built}T12:00:00Z`).toLocaleDateString("es-ES", { dateStyle: "long" });
  return (
    <main className="mx-auto max-w-3xl px-6 py-10 sm:py-16">
      <Link href="/" className="inline-flex items-center gap-2 font-bold text-brand hover:underline">
        <ArrowLeft className="size-4" /> Volver a la ciudad
      </Link>
      <h1 className="mt-6 font-display text-5xl/tight font-bold text-balance">De dónde salen los datos</h1>
      <p className="mt-4 max-w-prose text-lg text-pretty">
        Esta Córdoba tiene {number(counts.buildings)} edificios, {number(counts.trees)} árboles y{" "}
        {number(counts.places)} lugares que descubrir. {number(counts.photographed)} edificios llevan los
        colores de su propia fotografía y {number(counts.portals)} portales tienen su número. Todo se ha
        reconstruido con datos y materiales abiertos, por última vez el {date}.
      </p>
      <ul className="mt-10 divide-y divide-line border-y border-line">
        {sources.map(({ name, what, url, licence }) => (
          <li key={name} className="grid gap-x-8 gap-y-1 py-4 sm:grid-cols-[1fr_auto]">
            <a
              href={url}
              rel="noreferrer"
              target="_blank"
              className="font-display text-xl font-bold hover:text-brand"
            >
              {name}
            </a>
            <span className="text-sm text-muted sm:self-center sm:text-right">{licence}</span>
            <p className="text-pretty sm:col-span-2">{what}</p>
          </li>
        ))}
      </ul>
      <h2 className="mt-12 font-display text-3xl font-bold">Qué es una recreación</h2>
      <ul className="mt-4 max-w-prose list-disc space-y-2 pl-5 text-pretty marker:text-brand">
        {RECREATED.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      <p className="mt-10 max-w-prose text-muted">
        Contiene información del Catastro, © Instituto Geográfico Nacional de España y © colaboradores de
        OpenStreetMap. La fotografía de cada lugar lleva junto a ella su autor y su licencia. Las de las
        fachadas las enseña el propio Catastro cuando se toca un edificio: aquí no se guarda ninguna.
      </p>
    </main>
  );
}
