/**
 * What hangs from the façades, one metre wide or tall so that every copy can be stretched to its window. The
 * wall is the plane z = 0, z grows towards the street, and what is painted white takes the colour of its copy.
 */
import { BufferGeometry, Matrix4, SphereGeometry } from "three";

import { hash } from "@/lib/world/geometry";
import { IRON, Kit, LAMP, Stuff, type Finish } from "../kit";

const BODY: Finish = { colour: "#ffffff" };
const CLAY: Finish = { colour: "#a4583a" };

/** An iron balcony on a slab: its floor is y = 0. */
export function balcony(): BufferGeometry {
  const kit = new Kit().box(0, -0.13, 0.29, 1, 0.13, 0.58, BODY).box(0, -0.21, 0.2, 0.94, 0.08, 0.4, BODY);
  const front = 0.54;
  for (const [y, thick] of [
    [0.98, 0.035],
    [0.1, 0.022],
  ]) {
    kit.box(0, y, front, 0.98, thick, 0.04, IRON);
    for (const x of [-0.48, 0.48]) kit.box(x, y, front / 2, 0.02, thick, front, IRON);
  }
  for (let i = 0; i < 15; i++) kit.box(-0.48 + (i * 0.96) / 14, 0.02, front, 0.012, 0.98, 0.016, IRON);
  for (const x of [-0.48, 0.48])
    for (const z of [0.1, 0.24, 0.38]) kit.box(x, 0.02, z, 0.012, 0.98, 0.016, IRON);
  return kit.build();
}

/** A balcony with a wall instead of a railing, one metre tall: its floor is y = 0. */
export function parapet(): BufferGeometry {
  return new Kit()
    .box(0, -0.13, 0.29, 1, 0.13, 0.58, BODY)
    .box(0, 0, 0.53, 1, 1, 0.1, BODY)
    .box(-0.48, 0, 0.24, 0.04, 1, 0.48, BODY)
    .box(0.48, 0, 0.24, 0.04, 1, 0.48, BODY)
    .box(0, 1, 0.53, 1.01, 0.04, 0.14, { colour: "#d8d2c6" })
    .build();
}

/** A balcony closed with glass, one metre tall. */
export function bay(): BufferGeometry {
  const kit = new Kit().box(0, 0, 0.27, 1, 0.06, 0.58, BODY).box(0, 0.94, 0.27, 1, 0.06, 0.58, BODY);
  kit.box(0, 0.06, 0.25, 0.95, 0.88, 0.5, { colour: "#39444c", stuff: Stuff.Glass });
  for (const y of [0.05, 0.36, 0.91]) kit.box(0, y, 0.52, 0.97, 0.035, 0.04, BODY);
  for (let i = 0; i <= 4; i++) kit.box(-0.48 + i * 0.24, 0.05, 0.52, 0.03, 0.88, 0.04, BODY);
  for (const x of [-0.485, 0.485]) kit.box(x, 0.05, 0.26, 0.03, 0.88, 0.5, BODY);
  return kit.build();
}

/** The bars of a window, one metre by one metre with its corner at the bottom. */
export function grille(): BufferGeometry {
  const kit = new Kit();
  const out = 0.11;
  for (let i = 0; i < 9; i++) kit.box(-0.48 + (i * 0.96) / 8, 0, out, 0.014, 1, 0.016, IRON);
  for (const y of [0.02, 0.35, 0.66, 0.96]) kit.box(0, y, out, 1, 0.012, 0.03, IRON);
  for (const x of [-0.49, 0.49])
    for (const y of [0.02, 0.96]) kit.box(x, y, out / 2, 0.015, 0.012, out, IRON);
  return kit.build();
}

/** A cloth awning that comes down from y = 0. */
export function awning(): BufferGeometry {
  const slope = new Matrix4().makeRotationX(0.72).setPosition(0, -0.32, 0.4);
  const kit = new Kit().box(0, -0.06, 0.05, 1, 0.1, 0.1, { colour: "#c9c6bd" });
  const cloth = new Kit().box(0, -0.008, 0, 0.98, 0.016, 1.05, BODY).build();
  kit.add(cloth, BODY, slope);
  return kit.box(0, -0.84, 0.78, 0.98, 0.18, 0.012, BODY).build();
}

export function conditioner(): BufferGeometry {
  return new Kit()
    .box(0, 0, 0.2, 0.82, 0.56, 0.3, { colour: "#d7d5ce" })
    .add(
      new SphereGeometry(0.21, 14, 8).scale(1, 1, 0.12),
      { colour: "#4a4c4d" },
      new Matrix4().setPosition(-0.12, 0.28, 0.345),
    )
    .box(0, -0.05, 0.16, 0.7, 0.05, 0.32, { colour: "#8a8a86" })
    .build();
}

/** A flowerpot with its geranium. */
export function pot(): BufferGeometry {
  const kit = new Kit().cylinder(0, 0, 0, 0.1, 0.07, 0.17, CLAY, 9);
  for (let i = 0; i < 9; i++) {
    const [turn, out] = [hash(i) * 6.28, hash(i + 9) * 0.11];
    const spot = new Matrix4().setPosition(
      Math.cos(turn) * out,
      0.2 + hash(i + 20) * 0.13,
      Math.sin(turn) * out,
    );
    const leaves: Finish = { colour: i % 2 ? "#4d6b34" : "#3e5a2c", stuff: Stuff.Leaves };
    kit.add(new SphereGeometry(0.075, 6, 5), leaves, spot);
  }
  for (let i = 0; i < 8; i++) {
    const [turn, out] = [hash(i + 50) * 6.28, 0.05 + hash(i + 60) * 0.12];
    const spot = new Matrix4().setPosition(
      Math.cos(turn) * out,
      0.27 + hash(i + 70) * 0.12,
      Math.sin(turn) * out,
    );
    kit.add(new SphereGeometry(0.03, 5, 4), BODY, spot);
  }
  return kit.build();
}

/** The cap of a parapet, along the wall. */
export function coping(): BufferGeometry {
  return new Kit().box(0, -0.03, -0.1, 1, 0.09, 0.36, BODY).build();
}

/** The moulding between the last floor and the parapet. */
export function cornice(): BufferGeometry {
  return new Kit()
    .box(0, -0.3, 0.05, 1, 0.1, 0.1, BODY)
    .box(0, -0.2, 0.09, 1, 0.09, 0.18, BODY)
    .box(0, -0.11, 0.15, 1, 0.1, 0.3, BODY)
    .build();
}

/** A metre of the edge of a tiled roof, over the wall. */
export function eave(): BufferGeometry {
  const kit = new Kit().box(0, -0.16, 0.08, 1, 0.1, 0.16, { colour: "#e4ddcf" });
  const lean = new Matrix4().makeRotationX(0.32);
  for (let i = 0; i < 6; i++) {
    const x = -0.5 + (i + 0.5) / 6;
    const tile = new Kit().bar([0, 0, -0.35], [0, 0, 0.32], 0.072, BODY, 7).build();
    kit.add(tile, BODY, new Matrix4().makeTranslation(x, 0.02, 0).multiply(lean));
  }
  return kit.box(0, -0.06, 0.06, 1, 0.03, 0.42, { colour: "#8a5c42" }).build();
}

/** A drainpipe a metre tall. */
export function pipe(): BufferGeometry {
  return new Kit().cylinder(0, 0, 0.07, 0.042, 0.042, 1, BODY, 7).build();
}

/** The threshold of a door. */
export function doorstep(): BufferGeometry {
  return new Kit().box(0, -1, 0.02, 1, 1, 0.34, { colour: "#b9ab94", stuff: Stuff.Marble }).build();
}

/** The lanterns of the old town that hang from the walls. */
export function wallLantern(): BufferGeometry {
  return new Kit()
    .bar([0, 0.2, 0], [0, 0.32, 0.62], 0.016, IRON)
    .bar([0, -0.18, 0], [0, 0.3, 0.52], 0.012, IRON)
    .cylinder(0, -0.26, 0.62, 0.15, 0.085, 0.36, LAMP, 6)
    .cylinder(0, 0.1, 0.62, 0.02, 0.19, 0.16, IRON, 6)
    .sphere(0, 0.29, 0.62, 0.035, IRON, 1, 6)
    .build();
}

export function antenna(): BufferGeometry {
  const kit = new Kit()
    .cylinder(0, 0, 0, 0.018, 0.022, 2.6, IRON, 5)
    .bar([0, 2.4, -0.5], [0, 2.4, 0.5], 0.012, IRON);
  for (let i = 0; i < 7; i++) {
    const [z, half] = [-0.45 + i * 0.15, 0.2 + i * 0.03];
    kit.bar([-half, 2.4, z], [half, 2.4, z], 0.006, IRON, 4);
  }
  return kit.build();
}
