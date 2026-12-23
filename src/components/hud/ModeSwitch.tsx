"use client";
/** On foot, by car or by drone; with the speed and the height when they matter. */
import { Car, Drone, Footprints, type LucideIcon } from "lucide-react";

import { cx } from "@/components/ui/styles";
import type { Mode } from "@/engine/actors/player";
import { useGame } from "@/stores/game";

const MODES: { mode: Mode; name: string; icon: LucideIcon }[] = [
  { mode: "walk", name: "A pie", icon: Footprints },
  { mode: "drive", name: "En coche", icon: Car },
  { mode: "fly", name: "En dron", icon: Drone },
];

export function ModeSwitch() {
  const mode = useGame((state) => state.status?.mode ?? "walk");
  const speed = useGame((state) => Math.round((state.status?.speed ?? 0) * 3.6));
  const up = useGame((state) => Math.round(state.status?.up ?? 0));
  const game = useGame((state) => state.game);
  return (
    <div className="flex flex-col items-center gap-1.5">
      {mode !== "walk" && (
        <p className="rounded-full bg-surface/90 px-3 py-0.5 text-sm font-bold tabular-nums shadow-panel">
          {speed} km/h{mode === "fly" && ` · ${up} m de altura`}
        </p>
      )}
      <div
        role="radiogroup"
        aria-label="Cómo moverse"
        className="pointer-events-auto flex rounded-full bg-surface p-1 shadow-panel"
      >
        {MODES.map(({ mode: option, name, icon: Icon }) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            onClick={() => game?.setMode(option)}
            className={cx(
              "flex min-h-10 cursor-pointer items-center gap-2 rounded-full px-3.5 font-bold transition-colors",
              mode === option ? "bg-brand text-on-brand" : "text-muted hover:text-ink",
            )}
          >
            <Icon className="size-5" />
            <span className={mode === option ? "" : "sr-only sm:not-sr-only"}>{name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
