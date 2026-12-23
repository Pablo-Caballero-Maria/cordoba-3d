"use client";
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

import { Panel } from "@/components/ui/Panel";
import { USES } from "@/lib/world/styles";
import type { Owner } from "@/lib/world/tile";

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2 last:border-0">
      <dt className="text-muted">{name}</dt>
      <dd className="text-right font-bold tabular-nums">{children}</dd>
    </div>
  );
}

/** How old a building is, said as people do. */
export function age(year: number, now = new Date().getFullYear()): string {
  const years = now - year;
  if (years <= 1) return "recién construido";
  return `${years} años`;
}

const catastroUrl = (ref: string): string =>
  "https://www1.sedecatastro.gob.es/CYCBienInmueble/OVCListaBienes.aspx" +
  `?rc1=${ref.slice(0, 7)}&rc2=${ref.slice(7, 14)}`;

export function BuildingPanel({ owner }: { owner: Owner }) {
  const [ref, use, year, homes, floors, name] = owner;
  const kind = USES[use];
  return (
    <Panel
      key={ref || name}
      title={name || (kind ? `Edificio ${kind.toLowerCase()}` : "Edificio")}
      kicker="Lo que dice el Catastro"
    >
      <dl>
        {year > 0 && (
          <Fact name="Construido en">
            {year} · {age(year)}
          </Fact>
        )}
        {kind && <Fact name="Uso">{kind}</Fact>}
        {floors > 0 && <Fact name="Plantas">{floors}</Fact>}
        {homes > 0 && <Fact name="Viviendas">{homes}</Fact>}
        {ref && <Fact name="Referencia catastral">{ref}</Fact>}
      </dl>
      {ref && (
        <a
          href={catastroUrl(ref)}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-2 font-bold text-brand hover:underline"
        >
          <ExternalLink className="size-4" /> Ver en la Sede del Catastro
        </a>
      )}
      <p className="mt-4 text-sm text-muted">
        La forma y la altura salen del Catastro y del vuelo LiDAR del IGN. El dibujo de la fachada es una
        recreación según su uso, su época y el color que se ve en la ortofoto.
      </p>
    </Panel>
  );
}
