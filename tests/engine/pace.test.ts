import { describe, expect, it } from "vitest";

import { Pace } from "@/engine/pace";

/** Runs some seconds of game at a steady rate and says how many times the share changed. */
function run(pace: Pace, seconds: number, rate: number): number {
  let changes = 0;
  for (let i = 0; i < seconds * rate; i++) if (pace.note(1 / rate)) changes += 1;
  return changes;
}

describe("Pace", () => {
  it("keeps every pixel at 30 images per second", () => {
    const pace = new Pace();
    expect(run(pace, 60, 30)).toBe(0);
    expect(pace.share).toBe(1);
  });

  it("gives pixels up below 30, a step at a time and down to half", () => {
    const pace = new Pace();
    expect(run(pace, 1.6, 20)).toBe(1);
    expect(pace.share).toBeCloseTo(0.85);
    run(pace, 30, 20);
    expect(pace.share).toBe(0.5);
  });

  it("takes them back when there is time to spare, later each time it fails", () => {
    const pace = new Pace();
    const recover = (): number => {
      pace.forget();
      run(pace, 1.6, 20);
      let seconds = 0;
      while (pace.share < 1) {
        run(pace, 1, 60);
        seconds += 1;
      }
      return seconds;
    };
    const first = recover();
    expect(recover()).toBeGreaterThan(first);
  });

  it("doesn't mind a hitch now and then", () => {
    const pace = new Pace();
    let changes = 0;
    for (let i = 0; i < 600; i++) if (pace.note(i % 45 === 20 ? 0.7 : 1 / 60)) changes += 1;
    expect(changes).toBe(0);
    expect(pace.share).toBe(1);
  });

  it("forgets what it measured while loading", () => {
    const pace = new Pace();
    run(pace, 1.4, 10);
    pace.forget();
    expect(run(pace, 1.4, 60)).toBe(0);
  });
});
