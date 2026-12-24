/** The white balance of the camera. */
import { describe, expect, it } from "vitest";

import { whiteBalance } from "@/engine/balance";

const SUN = [1, 0.8, 0.55] as const;
const SKY = [0.16, 0.2, 0.26] as const;
const tint = (light: readonly number[], balance: readonly number[]): number =>
  (light[0] * balance[0]) / (light[2] * balance[2]);
const together = SUN.map((value, channel) => value + SKY[channel]);

describe("the white balance", () => {
  it("makes white look white by day, and leaves its gold to the dusk", () => {
    const raw = together[0] / together[2];
    const noon = tint(together, whiteBalance([SUN, SKY], 40));
    const dusk = tint(together, whiteBalance([SUN, SKY], 1));
    expect(noon).toBeGreaterThan(1);
    expect(noon).toBeLessThan(1.14);
    expect(dusk).toBeGreaterThan(1.25);
    expect(dusk).toBeLessThan(raw);
  });

  it("does nothing at night or without light", () => {
    for (const value of whiteBalance([SUN], -20)) expect(value).toBeCloseTo(1);
    for (const value of whiteBalance([], 40)) expect(value).toBeCloseTo(1);
  });

  it("keeps the picture as light as it was", () => {
    const [r, g, b] = whiteBalance([SUN, SKY], 40);
    const light = (red: number, green: number, blue: number): number =>
      red * 0.2126 + green * 0.7152 + blue * 0.0722;
    expect(light(together[0] * r, together[1] * g, together[2] * b)).toBeCloseTo(
      light(together[0], together[1], together[2]),
    );
  });
});
