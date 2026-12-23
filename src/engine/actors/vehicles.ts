/** Cars, vans and buses: bodies made from their profile, painted by instance, with lights at night. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { LAMPLIGHT, patchShader, type SharedUniforms } from "../materials/shared";

/** What a piece is made of: 0 paint, 1 glass, 2 tyre, 3 headlight, 4 tail light, 5 dark plastic, 6 metal. */
const Part = { Paint: 0, Glass: 1, Tyre: 2, Head: 3, Tail: 4, Dark: 5, Metal: 6 } as const;

function tag(geometry: BufferGeometry, part: number, matrix?: Matrix4): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  if (matrix) plain.applyMatrix4(matrix);
  plain.deleteAttribute("uv");
  const count = plain.getAttribute("position").count;
  plain.setAttribute("part", new BufferAttribute(new Float32Array(count).fill(part), 1));
  return plain;
}

/** A side profile (z forwards, y up) as wide as the car, with its edges rounded. */
function body(profile: [z: number, y: number][], width: number, part: number, bevel = 0.07): BufferGeometry {
  const shape = new Shape();
  profile.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
  shape.closePath();
  const depth = width - bevel * 2;
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelSize: bevel * 0.7,
    bevelThickness: bevel,
    bevelSegments: 2,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(Math.PI / 2);
  return tag(geometry, part);
}

function wheels(axles: number[], track: number, radius: number): BufferGeometry[] {
  return axles.flatMap((z) =>
    [-1, 1].flatMap((side) => {
      const place = (r: number, w: number, part: number, out: number) =>
        tag(
          new CylinderGeometry(r, r, w, 16),
          part,
          new Matrix4().makeRotationZ(Math.PI / 2).setPosition(side * (track + out), radius, z),
        );
      return [place(radius, 0.22, Part.Tyre, 0), place(radius * 0.62, 0.22, Part.Metal, 0.012)];
    }),
  );
}

function lamp(x: number, y: number, z: number, w: number, h: number, part: number): BufferGeometry {
  const turn = part === Part.Tail ? new Matrix4().makeRotationY(Math.PI) : new Matrix4();
  return tag(new PlaneGeometry(w, h), part, turn.setPosition(x, y, z));
}

export interface VehicleShape {
  geometry: BufferGeometry;
  length: number;
  width: number;
}

function car(length: number, height: number, width: number, kind: "hatch" | "suv" | "van"): VehicleShape {
  const half = length / 2;
  const waist = height * (kind === "suv" ? 0.6 : 0.57);
  const low = kind === "suv" ? 0.28 : 0.2;
  const shell = body(
    [
      [-half, low + 0.12],
      [-half + 0.12, low],
      [half - 0.15, low],
      [half, low + 0.16],
      [half - 0.02, waist * 0.78],
      [half - 0.2, waist * 0.9],
      [half * (kind === "van" ? 0.6 : 0.42), waist],
      [-half + 0.06, waist + 0.03],
    ],
    width,
    Part.Paint,
  );
  const front = kind === "van" ? 0.6 : 0.42;
  const cabin: [number, number][] = [
    [half * front + 0.04, waist - 0.02],
    [half * (front - 0.42), height - 0.06],
    [kind === "hatch" ? -half * 0.55 : -half * 0.8, height - 0.06],
    [-half + 0.16, waist - 0.02],
  ];
  const roof: [number, number][] = [
    [half * (front - 0.4), height - 0.085],
    [half * (front - 0.5), height],
    [kind === "hatch" ? -half * 0.5 : -half * 0.76, height - 0.01],
    [kind === "hatch" ? -half * 0.6 : -half * 0.84, height - 0.085],
  ];
  const radius = kind === "suv" ? 0.36 : 0.32;
  const parts = [
    shell,
    body(cabin, width - 0.2, Part.Glass, 0.1),
    body(roof, width - 0.22, Part.Paint, 0.08),
    ...wheels([half * 0.62, -half * 0.6], width / 2 - 0.12, radius),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      lamp(side * (width / 2 - 0.3), waist * 0.74, half + 0.045, 0.38, 0.15, Part.Head),
      lamp(side * (width / 2 - 0.24), waist * 0.86, -half - 0.05, 0.3, 0.17, Part.Tail),
      tag(
        new CylinderGeometry(0.07, 0.07, 0.14, 6),
        Part.Paint,
        new Matrix4()
          .makeRotationZ(Math.PI / 2)
          .setPosition(side * (width / 2 + 0.08), waist + 0.08, half * 0.3),
      ),
    );
  }
  parts.push(lamp(0, low + 0.2, half + 0.048, width * 0.55, 0.16, Part.Dark));
  return { geometry: mergeGeometries(parts), length, width };
}

function bus(): VehicleShape {
  const [length, width, height] = [12, 2.55, 3.1];
  const half = length / 2;
  const parts = [
    body(
      [
        [-half, 0.3],
        [half - 0.05, 0.3],
        [half, 0.5],
        [half - 0.05, height - 0.25],
        [half - 0.3, height],
        [-half + 0.1, height],
        [-half, height - 0.2],
      ],
      width,
      Part.Paint,
      0.09,
    ),
    // The band of windows, a little prouder than the body.
    body(
      [
        [-half + 0.25, 1.3],
        [half + 0.02, 1.1],
        [half - 0.02, 2.55],
        [-half + 0.25, 2.55],
      ],
      width + 0.03,
      Part.Glass,
      0.05,
    ),
    ...wheels([half * 0.55, -half * 0.45], width / 2 - 0.1, 0.48),
    lamp(0, 2.78, half + 0.07, 1.7, 0.28, Part.Head),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      lamp(side * 0.95, 0.75, half + 0.09, 0.42, 0.2, Part.Head),
      lamp(side * 1.0, 0.95, -half - 0.09, 0.3, 0.36, Part.Tail),
    );
  }
  return { geometry: mergeGeometries(parts), length, width };
}

export const VEHICLES: readonly VehicleShape[] = [
  car(4.1, 1.47, 1.76, "hatch"),
  car(4.5, 1.66, 1.86, "suv"),
  car(4.6, 1.86, 1.86, "van"),
  bus(),
];
export const BUS = 3;

export const PAINTS = [
  "#f2f1ed",
  "#f2f1ed",
  "#c9ccce",
  "#8b9095",
  "#3c4046",
  "#17191c",
  "#a3271f",
  "#24406e",
  "#5b6b52",
  "#c7b48c",
];

export function createVehicleMaterial(shared: SharedUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 });
  material.onBeforeCompile = (shader) =>
    patchShader(shader, shared, {
      vertexHead: "attribute float part;\nflat varying float vPart;\nvarying vec3 vPlace;\n",
      fragmentHead: `uniform float uNight;\nflat varying float vPart;\nvarying vec3 vPlace;\n${LAMPLIGHT}`,
      vertex: {
        begin_vertex:
          "vec3 transformed = position;\nvPart = part;\nvPlace = (instanceMatrix * vec4(position, 1.0)).xyz;",
      },
      fragment: {
        color_fragment: /* glsl */ `
          vec3 paint = vec3(1.0);
          #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR) || defined(USE_COLOR_ALPHA)
            paint = vColor.rgb;
          #endif
          float rough = 0.32, metal = 0.2;
          vec3 glow = vec3(0.0);
          if (vPart < 0.5) diffuseColor.rgb = paint;
          else if (vPart < 1.5) { diffuseColor.rgb = vec3(0.012, 0.016, 0.02); rough = 0.05; metal = 0.4; }
          else if (vPart < 2.5) { diffuseColor.rgb = vec3(0.012); rough = 0.9; metal = 0.0; }
          else if (vPart < 3.5) { diffuseColor.rgb = vec3(0.85); glow = vec3(1.0, 0.93, 0.78) * uNight * 5.0; }
          else if (vPart < 4.5) { diffuseColor.rgb = vec3(0.35, 0.01, 0.01); glow = vec3(1.0, 0.04, 0.02) * (0.12 + uNight * 1.6); }
          else if (vPart < 5.5) { diffuseColor.rgb = vec3(0.02); rough = 0.7; }
          else { diffuseColor.rgb = vec3(0.45); rough = 0.35; metal = 0.8; }`,
        roughnessmap_fragment: "float roughnessFactor = rough;",
        metalnessmap_fragment: "float metalnessFactor = metal;",
        emissivemap_fragment:
          "totalEmissiveRadiance += glow + diffuseColor.rgb * lampLight(vPlace, 1.0, uNight);",
      },
    });
  material.customProgramCacheKey = () => "vehicle";
  return material;
}

export function createFleet(
  shape: VehicleShape,
  size: number,
  material: MeshStandardMaterial,
): InstancedMesh {
  const fleet = new InstancedMesh(shape.geometry, material, size);
  fleet.castShadow = true;
  fleet.receiveShadow = true;
  fleet.frustumCulled = false;
  fleet.count = 0;
  const white = new Color("#ffffff");
  for (let i = 0; i < size; i++) fleet.setColorAt(i, white);
  return fleet;
}
