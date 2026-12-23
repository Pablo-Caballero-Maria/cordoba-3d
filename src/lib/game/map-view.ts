/** The big map: how its picture is moved, enlarged and read. Metres of the game to pixels of the screen. */

export interface MapView {
  /** The point in the middle, in metres. */
  x: number;
  z: number;
  /** Pixels per metre. */
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export const LEAST_ZOOM = 0.05;
export const MOST_ZOOM = 3;

export const toScreen = (view: MapView, size: Size, x: number, z: number): [px: number, py: number] => [
  (x - view.x) * view.zoom + size.width / 2,
  (z - view.z) * view.zoom + size.height / 2,
];

export const toWorld = (view: MapView, size: Size, px: number, py: number): [x: number, z: number] => [
  (px - size.width / 2) / view.zoom + view.x,
  (py - size.height / 2) / view.zoom + view.z,
];

/** Enlarges the map around a point of the screen, which stays where it is. */
export function zoomAt(view: MapView, size: Size, px: number, py: number, factor: number): MapView {
  const zoom = Math.min(Math.max(view.zoom * factor, LEAST_ZOOM), MOST_ZOOM);
  const [x, z] = toWorld(view, size, px, py);
  return { zoom, x: x - (px - size.width / 2) / zoom, z: z - (py - size.height / 2) / zoom };
}

/** The nearest of some points to one of the screen, within some pixels. */
export function nearestTo<T extends { x: number; z: number }>(
  items: readonly T[],
  view: MapView,
  size: Size,
  px: number,
  py: number,
  reach: number,
): T | null {
  let best: T | null = null;
  let gap = reach;
  for (const item of items) {
    const [ix, iy] = toScreen(view, size, item.x, item.z);
    const distance = Math.hypot(ix - px, iy - py);
    if (distance < gap) {
      gap = distance;
      best = item;
    }
  }
  return best;
}
