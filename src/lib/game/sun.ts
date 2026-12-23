/** Where the sun is over Córdoba (NOAA's formulas, good to a tenth of a degree). */

export const CORDOBA = { latitude: 37.879, longitude: -4.7794, timeZone: "Europe/Madrid" } as const;

const RADIANS = Math.PI / 180;

export interface SunPosition {
  /** Radians over the horizon; negative at night. */
  altitude: number;
  /** Radians from the north, clockwise. */
  azimuth: number;
}

export function sunPosition(
  date: Date,
  { latitude, longitude } = CORDOBA as { latitude: number; longitude: number },
): SunPosition {
  const days = date.getTime() / 86_400_000 + 2440587.5 - 2451545;
  const century = days / 36525;
  const meanLongitude = (280.46646 + century * (36000.76983 + century * 0.0003032)) % 360;
  const anomaly = (357.52911 + century * (35999.05029 - 0.0001537 * century)) * RADIANS;
  const centre =
    Math.sin(anomaly) * (1.914602 - century * 0.004817) +
    Math.sin(2 * anomaly) * 0.019993 +
    Math.sin(3 * anomaly) * 0.000289;
  const longitudeOfSun = (meanLongitude + centre - 0.00569) * RADIANS;
  const tilt = (23.439291 - century * 0.0130042) * RADIANS;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitudeOfSun));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitudeOfSun), Math.cos(longitudeOfSun));
  const sidereal = (280.46061837 + 360.98564736629 * days + longitude) * RADIANS;
  const hour = sidereal - ascension;
  const phi = latitude * RADIANS;
  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour),
  );
  const azimuth = Math.atan2(
    -Math.sin(hour),
    Math.tan(declination) * Math.cos(phi) - Math.sin(phi) * Math.cos(hour),
  );
  return { altitude, azimuth: (azimuth + Math.PI * 2) % (Math.PI * 2) };
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: CORDOBA.timeZone,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** The hour in Córdoba (0 to 24, with decimals), wherever the player is. */
export function localHour(date: Date): number {
  const [hours, minutes, seconds] = clock.format(date).split(":").map(Number);
  return hours + minutes / 60 + seconds / 3600;
}

/** The same day at another hour of Córdoba. */
export function atHour(date: Date, hour: number): Date {
  return new Date(date.getTime() + (hour - localHour(date)) * 3_600_000);
}

/** An hour with decimals as a clock shows it. */
export function formatHour(hour: number): string {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60 + 1e-6);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
