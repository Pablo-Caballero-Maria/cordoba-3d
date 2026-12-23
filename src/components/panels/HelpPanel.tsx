"use client";
import Link from "next/link";

import { Panel } from "@/components/ui/Panel";

const KEYS: [keys: string[], what: string][] = [
  [["W", "A", "S", "D"], "Moverse (también con las flechas)"],
  [["Ratón"], "Arrastra para mirar; la rueda acerca y aleja"],
  [["Mayús"], "Correr o acelerar"],
  [["Espacio"], "Saltar, frenar o subir con el dron"],
  [["Q"], "Bajar con el dron"],
  [["V"], "Cambiar: a pie, coche, dron"],
  [["E"], "Leer sobre lo que tienes cerca"],
  [["M"], "Mapa de la ciudad"],
  [["B"], "Buscar una calle o un lugar"],
  [["P"], "Modo foto"],
  [["H"], "Claxon"],
  [["Esc"], "Cerrar o abrir los ajustes"],
];

export function HelpPanel() {
  return (
    <Panel title="Cómo se juega">
      <p className="mb-4 text-pretty">
        Pasea por la ciudad y acércate a las balizas: cada lugar descubierto da puntos. Toca cualquier
        edificio para ver sus datos, o una parada para saber qué autobús viene.
      </p>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5">
        {KEYS.map(([keys, what]) => (
          <div key={what} className="contents">
            <dt className="flex gap-1">
              {keys.map((key) => (
                <kbd
                  key={key}
                  className="rounded-md border border-b-2 border-line bg-surface-2 px-2 py-0.5 font-sans text-sm font-bold"
                >
                  {key}
                </kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-pretty">
        Con mando: sticks para moverte y mirar, A para saltar, X para leer e Y para cambiar de modo.
      </p>
      <p className="mt-4 border-t border-line pt-3">
        <Link href="/fuentes" className="font-bold text-brand hover:underline">
          De dónde salen los datos
        </Link>
      </p>
    </Panel>
  );
}
