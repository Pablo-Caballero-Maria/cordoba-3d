/** The weather in Córdoba right now, from Open-Meteo (free, without a key). */
import { z } from "@/lib/zod";
import { CORDOBA } from "./sun";

export const WEATHER_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${CORDOBA.latitude}&longitude=${CORDOBA.longitude}` +
  "&current=temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m&timezone=Europe%2FMadrid";

const reportSchema = z.object({
  current: z.object({
    temperature_2m: z.number(),
    precipitation: z.number(),
    weather_code: z.number(),
    cloud_cover: z.number(),
    wind_speed_10m: z.number(),
  }),
});

/** What the sky needs, 0 to 1 each. */
export interface SkyState {
  clouds: number;
  rain: number;
  fog: number;
}

export interface Report extends SkyState {
  temperature: number;
  /** km/h */
  wind: number;
  text: string;
}

const isBetween = (code: number, from: number, to: number): boolean => code >= from && code <= to;

/** The WMO code in words. */
export function describe(code: number): string {
  if (code === 0) return "Despejado";
  if (code <= 2) return "Poco nuboso";
  if (code === 3) return "Nublado";
  if (code === 45 || code === 48) return "Niebla";
  if (isBetween(code, 51, 57)) return "Llovizna";
  if (isBetween(code, 61, 67)) return "Lluvia";
  if (isBetween(code, 71, 77)) return "Nieve";
  if (isBetween(code, 80, 82)) return "Chubascos";
  if (code >= 95) return "Tormenta";
  return "Variable";
}

export function readReport(raw: unknown): Report {
  const { current } = reportSchema.parse(raw);
  const code = current.weather_code;
  const raining = isBetween(code, 51, 67) || isBetween(code, 80, 82) || code >= 95;
  return {
    temperature: Math.round(current.temperature_2m),
    wind: Math.round(current.wind_speed_10m),
    text: describe(code),
    clouds: current.cloud_cover / 100,
    // Drizzle already wets; from 6 mm in the hour it pours.
    rain: raining ? Math.min(0.25 + current.precipitation / 8, 1) : 0,
    fog: code === 45 || code === 48 ? 0.8 : 0,
  };
}

export async function fetchWeather(signal?: AbortSignal): Promise<Report> {
  const response = await fetch(WEATHER_URL, { signal });
  if (!response.ok) throw new Error(`Open-Meteo: ${response.status}`);
  return readReport(await response.json());
}

export type WeatherChoice = "real" | "clear" | "cloudy" | "rain" | "fog";

export const WEATHER_PRESETS: Record<Exclude<WeatherChoice, "real">, SkyState> = {
  clear: { clouds: 0.05, rain: 0, fog: 0 },
  cloudy: { clouds: 0.85, rain: 0, fog: 0 },
  rain: { clouds: 1, rain: 0.75, fog: 0.15 },
  fog: { clouds: 0.7, rain: 0, fog: 0.9 },
};
