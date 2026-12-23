"use client";
import { Footprints, Plane, Signpost } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { worldFile } from "@/lib/world/address";
import { setGoal, travelTo } from "@/components/game/actions";
import { CATEGORY_ICONS } from "@/components/ui/categories";
import { Panel } from "@/components/ui/Panel";
import { field, smallButton } from "@/components/ui/styles";
import { CATEGORY_INFO, around, formatDistance } from "@/lib/game/places";
import { search, type Found, type Street } from "@/lib/game/search";
import { useGame } from "@/stores/game";

export function SearchPanel() {
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query);
  const places = useGame((state) => state.data?.places);
  const { data: streets } = useQuery({
    queryKey: ["streets"],
    queryFn: async ({ signal }) => {
      const response = await fetch(worldFile("streets.json"), { signal });
      if (!response.ok) throw new Error(`streets.json: ${response.status}`);
      return (await response.json()) as Street[];
    },
  });
  const results = useMemo(() => {
    if (!places) return [];
    if (wanted.trim()) return search(wanted, places, streets ?? []);
    const status = useGame.getState().status;
    if (!status) return [];
    return around(places, status, 1500)
      .slice(0, 12)
      .map(({ place }): Found => ({
        kind: "place",
        key: place.id,
        name: place.name,
        x: place.x,
        z: place.z,
        place,
      }));
  }, [wanted, places, streets]);

  return (
    <Panel title="Buscar">
      <input
        type="search"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Una calle, una plaza, un monumento…"
        aria-label="Buscar calles y lugares"
        className={field()}
      />
      <h3 className="mt-4 mb-1 text-sm text-muted">{wanted.trim() ? "Resultados" : "Cerca de ti"}</h3>
      {results.length ? (
        <ul>
          {results.map((item) => (
            <Result key={item.key} item={item} />
          ))}
        </ul>
      ) : (
        <p>Nada con ese nombre. Prueba con otra palabra o sin abreviaturas.</p>
      )}
    </Panel>
  );
}

function Result({ item }: { item: Found }) {
  const open = useGame((state) => state.open);
  const gap = useGame((state) =>
    state.status ? formatDistance(Math.hypot(item.x - state.status.x, item.z - state.status.z)) : "",
  );
  const Icon = item.kind === "place" ? CATEGORY_ICONS[item.place.category] : Signpost;
  const { name, x, z } = item;
  return (
    <li className="flex items-center gap-1 border-b border-line py-1.5 last:border-0">
      <button
        type="button"
        onClick={() => (item.kind === "place" ? open({ kind: "place", id: item.place.id }) : travelTo(item))}
        className="flex min-w-0 grow cursor-pointer items-center gap-3 rounded-lg py-1 text-left hover:text-brand"
      >
        <Icon className="size-5 shrink-0 text-muted" />
        <span className="min-w-0">
          <span className="block truncate font-bold">{name}</span>
          <span className="block text-sm text-muted tabular-nums">
            {item.kind === "place" ? CATEGORY_INFO[item.place.category].one : "Calle"} · {gap}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => setGoal({ x, z, name })}
        aria-label={`Llévame a ${name}`}
        className={smallButton()}
      >
        <Footprints className="size-5" />
      </button>
      <button
        type="button"
        onClick={() => travelTo(item)}
        aria-label={`Viajar a ${name}`}
        className={smallButton()}
      >
        <Plane className="size-5" />
      </button>
    </li>
  );
}
