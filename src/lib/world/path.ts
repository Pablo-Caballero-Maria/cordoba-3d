/** A line made of straight stretches, to walk along it. */

export interface Spot {
  x: number;
  z: number;
  /** The direction of the line there. */
  dx: number;
  dz: number;
}

export class Path {
  /** How much of the line comes before each corner; the last one is its length. */
  readonly before: number[] = [0];
  private readonly corners: [x: number, z: number][];

  constructor(corners: readonly (readonly [x: number, z: number])[]) {
    this.corners = corners.map(([x, z]) => [x, z]);
    for (let i = 1; i < corners.length; i++) {
      const [[ax, az], [bx, bz]] = [corners[i - 1], corners[i]];
      this.before.push(this.before[i - 1] + Math.hypot(bx - ax, bz - az));
    }
  }

  get length(): number {
    return this.before[this.before.length - 1];
  }

  /** The point at some distance from the start. Before it and after the end, the line goes straight on. */
  at(along: number): Spot {
    let i = 0;
    while (i < this.corners.length - 2 && along > this.before[i + 1]) i++;
    const [[ax, az], [bx, bz]] = [this.corners[i], this.corners[i + 1]];
    const span = this.before[i + 1] - this.before[i] || 1;
    const [dx, dz] = [(bx - ax) / span, (bz - az) / span];
    const rest = along - this.before[i];
    return { x: ax + dx * rest, z: az + dz * rest, dx, dz };
  }
}
