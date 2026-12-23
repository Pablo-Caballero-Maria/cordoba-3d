/** Plane geometry shared by the collisions, the painter and the search of the nearest street. */

/** The closest point of a segment to (x, z): its distance squared and how far along it is (0 to 1). */
export function nearestOnSegment(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { squared: number; share: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const length = dx * dx + dz * dz;
  const share = length > 0 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / length, 0), 1) : 0;
  const ox = x - (ax + dx * share);
  const oz = z - (az + dz * share);
  return { squared: ox * ox + oz * oz, share };
}

/** Whether a point is inside a ring of pairs (even-odd rule). */
export function insideRing(
  x: number,
  z: number,
  plan: ArrayLike<number>,
  first: number,
  end: number,
): boolean {
  let inside = false;
  for (let i = first, j = end - 1; i < end; j = i++) {
    const zi = plan[i * 2 + 1];
    const zj = plan[j * 2 + 1];
    if (zi > z !== zj > z && x < ((plan[j * 2] - plan[i * 2]) * (z - zi)) / (zj - zi) + plan[i * 2])
      inside = !inside;
  }
  return inside;
}

/** A number between 0 and 1 that only depends on another one: the same place always looks the same. */
export function hash(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);
export const lerp = (a: number, b: number, share: number): number => a + (b - a) * share;
export const smoothstep = (low: number, high: number, value: number): number => {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Moves an angle towards another by the shortest way. */
export function turnTowards(from: number, to: number, share: number): number {
  const gap = ((((to - from + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return from + gap * share;
}
