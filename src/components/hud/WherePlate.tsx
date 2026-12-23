"use client";
/** Where and when: the name of the street as on its enamelled plate, the clock and the weather. */
import { useGame } from "@/stores/game";
import { formatHour } from "@/lib/game/sun";

export function WherePlate() {
  const street = useGame((state) => state.street);
  const hour = useGame((state) => (state.status ? formatHour(state.status.hour) : ""));
  const weather = useGame((state) => state.weather);
  return (
    <div className="pointer-events-auto max-w-[min(20rem,60vw)] rounded-xl bg-surface px-4 py-2.5 shadow-panel">
      <p className="truncate font-display text-lg/tight font-bold" aria-live="polite">
        {street || "Córdoba"}
      </p>
      <p className="text-sm text-muted tabular-nums">
        {hour}
        {weather && ` · ${weather.temperature} °C · ${weather.text}`}
      </p>
    </div>
  );
}
