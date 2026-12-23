"use client";
import { Check, ChevronDown, Trophy } from "lucide-react";
import { useMemo } from "react";

import { setGoal } from "@/components/game/actions";
import { CATEGORY_ICONS } from "@/components/ui/categories";
import { Panel } from "@/components/ui/Panel";
import { button, cx } from "@/components/ui/styles";
import { VoussoirArch } from "@/components/ui/Voussoirs";
import { CATEGORIES, CATEGORY_INFO, formatDistance, type Place } from "@/lib/game/places";
import { experience, levelOf, patiosFound } from "@/lib/game/progress";
import { PATIO_GOAL, ROUTES, routeProgress, type Route } from "@/lib/game/routes";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";

export function RoutesPanel() {
  const places = useGame((state) => state.data?.places);
  const progress = useProgress((state) => state.progress);
  const found = useMemo(() => new Set(Object.keys(progress.places)), [progress.places]);
  if (!places) return null;
  const points = experience(progress, places);
  const { level, rank, into, size } = levelOf(points);
  const patios = patiosFound(progress, places);
  const known = places.filter((place) => found.has(place.id)).length;
  return (
    <Panel title="Rutas y logros">
      <section className="text-center">
        <div className="relative mx-auto w-44">
          <VoussoirArch value={into / size} />
          <div className="absolute inset-x-0 top-[38%]">
            <p className="text-sm text-muted">Nivel</p>
            <p className="font-display text-4xl/none font-bold tabular-nums">{level}</p>
          </div>
        </div>
        <p className="mt-1 font-display text-xl font-bold">{rank}</p>
        <p className="text-sm text-muted tabular-nums">
          {points} puntos · faltan {size - into} para el siguiente nivel
        </p>
      </section>
      <dl className="my-4 grid grid-cols-3 gap-2 text-center text-sm">
        {(
          [
            ["A pie", progress.distance.walk],
            ["En coche", progress.distance.drive],
            ["En dron", progress.distance.fly],
          ] as const
        ).map(([name, metres]) => (
          <div key={name} className="rounded-lg bg-surface-2 py-2">
            <dt className="text-muted">{name}</dt>
            <dd className="font-bold tabular-nums">{formatDistance(metres)}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mb-1 font-display text-xl font-bold">Rutas</h3>
      <ul>
        {ROUTES.map((route) => (
          <RouteItem
            key={route.id}
            route={route}
            found={found}
            places={places}
            finished={Boolean(progress.routes[route.id])}
          />
        ))}
        <li className="flex items-center gap-3 py-3">
          <Trophy
            className={cx("size-5 shrink-0", progress.routes[PATIO_GOAL.id] ? "text-ochre" : "text-line")}
          />
          <span className="grow">
            <span className="block font-bold">{PATIO_GOAL.name}</span>
            <span className="block text-sm text-muted">
              Visita {PATIO_GOAL.target} patios, los que quieras
            </span>
          </span>
          <span className="font-bold tabular-nums">
            {Math.min(patios, PATIO_GOAL.target)}/{PATIO_GOAL.target}
          </span>
        </li>
      </ul>
      <h3 className="mt-4 mb-1 font-display text-xl font-bold">
        Lugares descubiertos{" "}
        <span className="font-sans text-base text-muted tabular-nums">
          {known} de {places.length}
        </span>
      </h3>
      <ul className="grid grid-cols-2 gap-x-4">
        {CATEGORIES.map((category) => {
          const all = places.filter((place) => place.category === category);
          const Icon = CATEGORY_ICONS[category];
          return (
            <li key={category} className="flex items-center gap-2 border-b border-line py-1.5 text-sm">
              <Icon className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 grow truncate">{CATEGORY_INFO[category].many}</span>
              <span className="tabular-nums">
                {all.filter((place) => found.has(place.id)).length}/{all.length}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function RouteItem({
  route,
  found,
  places,
  finished,
}: {
  route: Route;
  found: ReadonlySet<string>;
  places: readonly Place[];
  finished: boolean;
}) {
  const { done, total, next } = routeProgress(route, found);
  const stops = route.stops.flatMap((id) => places.find((place) => place.id === id) ?? []);
  const target = stops.find((place) => place.id === next);
  return (
    <li className="border-b border-line">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 py-3">
          <Trophy className={cx("size-5 shrink-0", finished ? "text-ochre" : "text-line")} />
          <span className="grow font-bold">{route.name}</span>
          <span className="font-bold tabular-nums">
            {done}/{total}
          </span>
          <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <p className="mb-2 text-pretty">{route.text}</p>
        <ol className="mb-3 text-sm">
          {stops.map((place) => (
            <li
              key={place.id}
              className={cx("flex items-center gap-2 py-0.5", found.has(place.id) && "text-muted")}
            >
              {found.has(place.id) ? (
                <Check className="size-4 text-patio" />
              ) : (
                <span className="mx-1 size-2 rounded-full bg-line" />
              )}
              {place.name}
            </li>
          ))}
        </ol>
        {target && (
          <button
            type="button"
            onClick={() => {
              setGoal({ x: target.x, z: target.z, name: target.name, place: target.id, route: route.id });
              useGame.getState().close();
            }}
            className={button("brand", "mb-4 w-full")}
          >
            {done ? "Seguir" : "Empezar"} · +{route.points}
          </button>
        )}
      </details>
    </li>
  );
}
