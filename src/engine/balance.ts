/** The white balance of the camera: what makes a whitewashed wall look white at noon and golden at dusk. */
type Rgb = readonly [number, number, number];

const SHARES = [0.2126, 0.7152, 0.0722] as const;

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return share * share * (3 - 2 * share);
};

/**
 * What to multiply each colour of the picture by. `lights` are those that fall on a wall, in linear light and as strong
 * as they are. Cameras, like eyes, take away nearly all the tint of the day, but little of the dusk's and none of the
 * night's.
 */
export function whiteBalance(lights: readonly Rgb[], degrees: number): [number, number, number] {
  const sum = [0, 1, 2].map((channel) => lights.reduce((all, light) => all + light[channel], 0));
  const grey = sum.reduce((all, value, channel) => all + value * SHARES[channel], 0);
  const used = 0.25 * smooth(-6, 2, degrees) + 0.53 * smooth(2, 18, degrees);
  const [red, green, blue] = sum.map((value) => (value > 1e-4 ? (grey / value) ** used : 1));
  // It doesn't make the picture lighter or darker.
  const [r, g, b] = SHARES;
  const whole = (red * sum[0] * r + green * sum[1] * g + blue * sum[2] * b) / Math.max(grey, 1e-4);
  const level = whole > 0 ? 1 / whole : 1;
  return [red * level, green * level, blue * level];
}
