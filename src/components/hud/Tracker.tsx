"use client";
/** Where the arrows on the ground lead and how much is left. */
import { MapPin, X } from "lucide-react";

import { useGame } from "@/stores/game";
import { formatDistance } from "@/lib/game/places";
import { ROUTES } from "@/lib/game/routes";
import { setGoal } from "@/components/game/actions";

export function Tracker() {
  const goal = useGame((state) => state.goal);
  const left = useGame((state) => state.status?.lead?.left);
  if (!goal) return null;
  const route = ROUTES.find((known) => known.id === goal.route);
  return (
    <div className="pointer-events-auto flex max-w-[min(20rem,60vw)] animate-rise items-center gap-3 rounded-xl bg-surface py-2 pr-2 pl-4 shadow-panel">
      <MapPin className="size-5 shrink-0 text-ochre" />
      <div className="min-w-0 grow">
        {route && <p className="truncate text-sm text-muted">{route.name}</p>}
        <p className="truncate font-bold">{goal.name}</p>
      </div>
      {left !== undefined && <span className="font-bold tabular-nums">{formatDistance(left)}</span>}
      <button
        type="button"
        onClick={() => setGoal(null)}
        aria-label="Dejar de seguir el camino"
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
