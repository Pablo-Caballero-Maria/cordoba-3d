"use client";
import { useId, type ReactNode } from "react";

import { Panel } from "@/components/ui/Panel";
import { button, cx, field } from "@/components/ui/styles";
import { formatHour } from "@/lib/game/sun";
import type { WeatherChoice } from "@/lib/game/weather";
import { useGame } from "@/stores/game";
import { useSettings, type Settings } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";

export function SettingsPanel() {
  const settings = useSettings();
  const theme = useThemeStore();
  const hour = useGame((state) => state.hour);
  const shown = useGame((state) => state.status?.hour ?? 12);
  const using = useGame((state) => state.game?.quality);
  const slider = useId();
  const weather = useId();
  return (
    <Panel title="Ajustes">
      <div className="grid gap-5">
        <div>
          <label htmlFor={slider} className="flex items-baseline justify-between font-bold">
            Hora <span className="tabular-nums">{formatHour(shown)}</span>
          </label>
          <input
            id={slider}
            type="range"
            min={0}
            max={23.75}
            step={0.25}
            value={shown}
            onChange={(event) => useGame.setState({ hour: Number(event.target.value) })}
            className="mt-2 w-full accent-brand"
          />
          <button
            type="button"
            disabled={hour === null}
            onClick={() => useGame.setState({ hour: null })}
            className={button("soft", "mt-2 w-full")}
          >
            Usar la hora real de Córdoba
          </button>
        </div>
        <div>
          <label htmlFor={weather} className="font-bold">
            Tiempo
          </label>
          <select
            id={weather}
            value={settings.weather}
            onChange={(event) => settings.set({ weather: event.target.value as WeatherChoice })}
            className={field("mt-2")}
          >
            <option value="real">El que hace ahora en Córdoba</option>
            <option value="clear">Despejado</option>
            <option value="cloudy">Nublado</option>
            <option value="rain">Lluvia</option>
            <option value="fog">Niebla</option>
          </select>
        </div>
        <Choice<Settings["ground"]>
          name="Suelo"
          value={settings.ground}
          options={[
            ["map", "Dibujado"],
            ["photo", "Foto aérea"],
          ]}
          onChange={(ground) => settings.set({ ground })}
        />
        <Choice<Settings["quality"]>
          name="Calidad"
          value={settings.quality}
          options={[
            ["auto", "Auto"],
            ["low", "Baja"],
            ["medium", "Media"],
            ["high", "Alta"],
          ]}
          onChange={(quality) => settings.set({ quality })}
          note={
            settings.quality === "auto" && using
              ? `En este equipo: ${{ minimal: "mínima", low: "baja", medium: "media", high: "alta" }[using]}.`
              : undefined
          }
        />
        <Choice<"light" | "dark">
          name="Aspecto de los paneles"
          value={theme.theme}
          options={[
            ["light", "Claro"],
            ["dark", "Oscuro"],
          ]}
          onChange={theme.setTheme}
        />
        <Toggle checked={settings.sound} onChange={(sound) => settings.set({ sound })}>
          Sonido
        </Toggle>
        <Toggle checked={settings.labels} onChange={(labels) => settings.set({ labels })}>
          Nombres sobre los lugares
        </Toggle>
      </div>
    </Panel>
  );
}

function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
  note,
}: {
  name: string;
  value: T;
  options: [value: T, name: string][];
  onChange: (value: T) => void;
  note?: ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label={name}>
      <p className="font-bold">{name}</p>
      <div className="mt-2 flex rounded-lg bg-surface-2 p-1">
        {options.map(([option, label]) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => onChange(option)}
            className={cx(
              "min-h-9 grow cursor-pointer rounded-md px-2 font-bold transition-colors",
              value === option ? "bg-surface text-ink shadow-xs" : "text-muted hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between font-bold">
      {children}
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="relative h-7 w-12 cursor-pointer appearance-none rounded-full bg-line transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-surface before:transition-transform checked:bg-brand checked:before:translate-x-5"
      />
    </label>
  );
}
