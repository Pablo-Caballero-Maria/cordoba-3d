"use client";
import { Panel } from "@/components/ui/Panel";
import { departures } from "@/lib/game/transit";
import { formatHour } from "@/lib/game/sun";
import { useGame } from "@/stores/game";

export function StopPanel({ stop }: { stop: number }) {
  const data = useGame((state) => state.data);
  // Once a minute is enough.
  const minute = useGame((state) => Math.floor((state.status?.hour ?? 0) * 60));
  const day = useGame((state) => state.game?.day ?? "workday");
  if (!data) return null;
  const [name] = data.transit.stops[stop];
  const next = departures(data.transit, stop, day, minute * 60, 10);
  return (
    <Panel key={stop} title={name} kicker={`Parada de AUCORSA · ${formatHour(minute / 60)}`}>
      {next.length ? (
        <ul>
          {next.map(({ line, headsign, minutes }, i) => (
            <li key={i} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
              <span
                className="min-w-11 rounded-md px-2 py-0.5 text-center font-bold text-white"
                style={{ backgroundColor: line.color }}
              >
                {line.name}
              </span>
              <span className="min-w-0 grow truncate">{headsign}</span>
              <span className="font-bold tabular-nums">{minutes ? `${minutes} min` : "Llegando"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No sale ningún autobús de aquí en las próximas dos horas.</p>
      )}
      <p className="mt-4 text-sm text-muted">
        Son las horas de paso previstas en el horario oficial, no la posición en directo.
      </p>
    </Panel>
  );
}
