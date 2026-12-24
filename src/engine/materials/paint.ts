/**
 * The light that a painted wall gives back. The colours come from photographs developed so that white is white, but old
 * whitewash gives back two thirds of the light, not all of it.
 */
import type { Color } from "three";

import { smoothstep } from "@/lib/world/geometry";

const [LOST, FROM, TO] = [0.24, 0.4, 0.85];

export const PAINTED = /* glsl */ `
vec3 painted(vec3 colour) {
  vec3 light = srgb(colour);
  return light * (1.0 - ${LOST} * smoothstep(${FROM}, ${TO}, dot(light, vec3(0.2126, 0.7152, 0.0722))));
}`;

/** The same for what hangs on the walls. Changes the colour it is given. */
export function painted(colour: Color): Color {
  const light = colour.r * 0.2126 + colour.g * 0.7152 + colour.b * 0.0722;
  return colour.multiplyScalar(1 - LOST * smoothstep(FROM, TO, light));
}
