/** The streets as a graph, for traffic, passers-by and routes (public/world/drive.bin and walk.bin). */
import type { WorldArray } from "./format";
import { nearestOnSegment } from "./geometry";
import { Way } from "./styles";

export interface Edge {
  from: number;
  to: number;
  way: number;
  width: number;
  oneway: boolean;
  bridge: boolean;
  /** Where its points start and end in `Network.plan`. */
  first: number;
  end: number;
  length: number;
}

export interface Exit {
  edge: number;
  forward: boolean;
}

export interface Spot {
  x: number;
  z: number;
  /** Radians from the south, as every heading in the game. */
  heading: number;
}

/** A point of an edge, and how far it is from the one asked for. */
export interface Closest {
  edge: number;
  along: number;
  x: number;
  z: number;
  gap: number;
}

/** A stretch of a route: from `begin` to `end` metres of an edge, coming from a node. */
interface Step {
  edge: number;
  from: number;
  begin: number;
  end: number;
}

/** Metres from the nearest street at which there is no way to somewhere. */
const FAR = 400;
const START = -1;
const GOAL = -2;
const CELL = 100;

/** How much longer the streets with traffic seem to someone who walks. */
const TOLLS: Partial<Record<number, number>> = {
  [Way.Primary]: 1.8,
  [Way.Secondary]: 1.5,
  [Way.Tertiary]: 1.25,
  [Way.Service]: 1.15,
  [Way.Cycleway]: 1.1,
  [Way.Path]: 1.1,
};
const toll = ({ way }: Edge): number => TOLLS[way] ?? 1;

export class Network {
  /** x, z in metres. */
  readonly nodes: Float32Array;
  readonly plan: Float32Array;
  readonly edges: Edge[] = [];
  private readonly exits: Exit[][];
  private readonly cells = new Map<string, number[]>();
  private main?: boolean[];

  constructor(arrays: Record<string, WorldArray>) {
    const { nodes, edgeNodes, edgeHead, edgeLength, edgePlan } = arrays;
    this.nodes = Float32Array.from(nodes, (v) => v / 10);
    this.plan = Float32Array.from(edgePlan, (v) => v / 10);
    this.exits = Array.from({ length: nodes.length / 2 }, () => []);
    let first = 0;
    for (let i = 0; i < edgeLength.length; i++) {
      const end = first + edgeLength[i];
      let length = 0;
      for (let k = first; k + 1 < end; k++) {
        length += Math.hypot(
          this.plan[k * 2 + 2] - this.plan[k * 2],
          this.plan[k * 2 + 3] - this.plan[k * 2 + 1],
        );
      }
      const [from, to] = [edgeNodes[i * 2], edgeNodes[i * 2 + 1]];
      const flags = edgeHead[i * 3 + 2];
      const oneway = !!(flags & 1);
      this.edges.push({
        from,
        to,
        way: edgeHead[i * 3],
        width: edgeHead[i * 3 + 1] / 5,
        oneway,
        bridge: !!(flags & 2),
        first,
        end,
        length,
      });
      this.exits[from].push({ edge: i, forward: true });
      if (!oneway) this.exits[to].push({ edge: i, forward: false });
      const middle = (first + end) >> 1;
      const key = cellKey(this.plan[middle * 2], this.plan[middle * 2 + 1]);
      const cell = this.cells.get(key);
      if (cell) cell.push(i);
      else this.cells.set(key, [i]);
      first = end;
    }
  }

  /** The edges whose middle is around a point. */
  around(x: number, z: number, reach: number): number[] {
    const found: number[] = [];
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
      for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
        const cell = this.cells.get(`${cx},${cz}`);
        if (cell) found.push(...cell);
      }
    }
    return found;
  }

  /** A point of an edge, at some metres from where one enters it and `side` metres to its right. */
  spot(index: number, forward: boolean, along: number, side = 0): Spot {
    const { first, end, length } = this.edges[index];
    let left = forward ? along : length - along;
    left = Math.min(Math.max(left, 0), length);
    for (let k = first; k + 1 < end; k++) {
      const [ax, az, bx, bz] = [
        this.plan[k * 2],
        this.plan[k * 2 + 1],
        this.plan[k * 2 + 2],
        this.plan[k * 2 + 3],
      ];
      const step = Math.hypot(bx - ax, bz - az);
      if (left > step && k + 2 < end) {
        left -= step;
        continue;
      }
      const share = step > 0 ? Math.min(left / step, 1) : 0;
      const way = forward ? 1 : -1;
      const [dx, dz] = step > 0 ? [((bx - ax) / step) * way, ((bz - az) / step) * way] : [0, 1];
      return {
        x: ax + (bx - ax) * share - dz * side,
        z: az + (bz - az) * share + dx * side,
        heading: Math.atan2(dx, dz),
      };
    }
    return { x: this.plan[first * 2], z: this.plan[first * 2 + 1], heading: 0 };
  }

  /** Where to go at the end of an edge; back only from a dead end. */
  next(index: number, forward: boolean, random: number): Exit | null {
    const node = forward ? this.edges[index].to : this.edges[index].from;
    const exits = this.exits[node].filter((exit) => exit.edge !== index);
    if (exits.length) return exits[Math.min(Math.floor(random * exits.length), exits.length - 1)];
    return this.exits[node].find((exit) => exit.edge === index) ?? null;
  }

  /** The point of the streets nearest to another one. Loose stretches, which lead nowhere, don't count. */
  closest(x: number, z: number): Closest | null {
    this.main ??= this.largestPart();
    let best = Infinity;
    let found: Closest | null = null;
    this.edges.forEach(({ from, first, end }, edge) => {
      if (!this.main![from]) return;
      let before = 0;
      for (let k = first; k + 1 < end; k++) {
        const [ax, az, bx, bz] = this.plan.subarray(k * 2, k * 2 + 4);
        const { squared, share } = nearestOnSegment(x, z, ax, az, bx, bz);
        const step = Math.hypot(bx - ax, bz - az);
        if (squared < best) {
          best = squared;
          found = {
            edge,
            along: before + step * share,
            x: ax + (bx - ax) * share,
            z: az + (bz - az) * share,
            gap: 0,
          };
        }
        before += step;
      }
    });
    if (found) (found as Closest).gap = Math.sqrt(best);
    return found;
  }

  /** The best way between two points along the streets, as pairs x, z; empty if there is none (A*). */
  route(from: { x: number; z: number }, to: { x: number; z: number }): number[] {
    const [start, goal] = [this.closest(from.x, from.z), this.closest(to.x, to.z)];
    if (!start || !goal || goal.gap > FAR) return [];
    if (start.edge === goal.edge) return this.stretch(start.edge, start.along, goal.along);
    const cost = new Map<number, number>();
    const came = new Map<number, Step>();
    const open = new Heap();
    const reach = (node: number, total: number, step: Step): void => {
      if (total >= (cost.get(node) ?? Infinity)) return;
      cost.set(node, total);
      came.set(node, step);
      const ahead =
        node === GOAL ? 0 : Math.hypot(this.nodes[node * 2] - goal.x, this.nodes[node * 2 + 1] - goal.z);
      open.push(node, total + ahead);
    };
    // Out of the first street by either end, and into the last one the same way.
    const [first, last] = [this.edges[start.edge], this.edges[goal.edge]];
    if (!first.oneway)
      reach(first.from, start.along * toll(first), {
        edge: start.edge,
        from: START,
        begin: start.along,
        end: 0,
      });
    reach(first.to, (first.length - start.along) * toll(first), {
      edge: start.edge,
      from: START,
      begin: start.along,
      end: first.length,
    });
    const done = new Set<number>();
    while (open.size) {
      const node = open.pop();
      if (node === GOAL) break;
      if (done.has(node)) continue;
      done.add(node);
      const spent = cost.get(node)!;
      if (node === last.from)
        reach(GOAL, spent + goal.along * toll(last), {
          edge: goal.edge,
          from: node,
          begin: 0,
          end: goal.along,
        });
      if (node === last.to && !last.oneway)
        reach(GOAL, spent + (last.length - goal.along) * toll(last), {
          edge: goal.edge,
          from: node,
          begin: last.length,
          end: goal.along,
        });
      for (const { edge: index, forward } of this.exits[node]) {
        const edge = this.edges[index];
        reach(forward ? edge.to : edge.from, spent + edge.length * toll(edge), {
          edge: index,
          from: node,
          begin: forward ? 0 : edge.length,
          end: forward ? edge.length : 0,
        });
      }
    }
    const steps: Step[] = [];
    for (let node = GOAL; node !== START;) {
      const step = came.get(node);
      if (!step) return [];
      steps.unshift(step);
      node = step.from;
    }
    return steps.flatMap((step) => this.stretch(step.edge, step.begin, step.end));
  }

  /** The points of an edge between two distances from its start, in the order they are walked. */
  private stretch(index: number, begin: number, end: number): number[] {
    const { first, end: stop } = this.edges[index];
    const [low, high] = [Math.min(begin, end), Math.max(begin, end)];
    const points: [number, number][] = [];
    let before = 0;
    for (let k = first; k < stop; k++) {
      const [x, z] = [this.plan[k * 2], this.plan[k * 2 + 1]];
      if (k > first) before += Math.hypot(x - this.plan[k * 2 - 2], z - this.plan[k * 2 - 1]);
      if (before > low && before < high) points.push([x, z]);
    }
    const [a, b] = [this.spot(index, true, low), this.spot(index, true, high)];
    points.unshift([a.x, a.z]);
    points.push([b.x, b.z]);
    return (begin > end ? points.reverse() : points).flat();
  }

  /** Which nodes belong to the biggest group of streets that touch each other. */
  private largestPart(): boolean[] {
    const beside: number[][] = this.exits.map(() => []);
    for (const { from, to } of this.edges) {
      beside[from].push(to);
      beside[to].push(from);
    }
    const part = new Int32Array(beside.length).fill(-1);
    let [best, size] = [0, 0];
    for (let seed = 0; seed < part.length; seed++) {
      if (part[seed] >= 0) continue;
      const group = [seed];
      part[seed] = seed;
      for (const node of group) {
        for (const next of beside[node]) {
          if (part[next] >= 0) continue;
          part[next] = seed;
          group.push(next);
        }
      }
      if (group.length > size) [best, size] = [seed, group.length];
    }
    return Array.from(part, (seed) => seed === best);
  }
}

const cellKey = (x: number, z: number): string => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** A binary heap: the node with the lowest priority comes out first. */
class Heap {
  private readonly items: [node: number, priority: number][] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: number, priority: number): void {
    const { items } = this;
    items.push([node, priority]);
    for (let i = items.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (items[parent][1] <= items[i][1]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): number {
    const { items } = this;
    const top = items[0][0];
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      for (let i = 0; ;) {
        const [left, right] = [i * 2 + 1, i * 2 + 2];
        let least = i;
        if (left < items.length && items[left][1] < items[least][1]) least = left;
        if (right < items.length && items[right][1] < items[least][1]) least = right;
        if (least === i) break;
        [items[least], items[i]] = [items[i], items[least]];
        i = least;
      }
    }
    return top;
  }
}
