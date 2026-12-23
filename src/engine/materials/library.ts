/**
 * The photographed materials (public/materials, made by the pipeline from Poly Haven's free ones). They only
 * hold substance: the colour comes from the city's data, and each picture says how much lighter or darker
 * every point is than its average, its relief and how rough it is.
 */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type IUniform,
} from "three";

/** Name of each layer and how many metres of wall or ground it covers. */
const LAYERS = [
  ["plaster", 2.4],
  ["render", 3],
  ["brick", 1.25],
  ["ashlar", 3.6],
  ["concrete", 3],
  ["tiles", 5],
  ["asphalt", 2.6],
  ["setts", 1.5],
  ["slabs", 2.4],
  ["paving", 2.4],
  ["grass", 2.2],
  ["earth", 3],
  ["gravel", 2],
  ["pebbles", 1.3],
  ["bark", 1.2],
  ["planks", 1.1],
] as const;

export type LayerName = (typeof LAYERS)[number][0];
export const layer = (name: LayerName): number => LAYERS.findIndex(([known]) => known === name);

export interface LibraryUniforms extends Record<string, IUniform> {
  uColours: IUniform<DataArrayTexture>;
  uReliefs: IUniform<DataArrayTexture>;
}

function stack(data: Uint8Array<ArrayBuffer>, side: number, colour: boolean, anisotropy: number) {
  const texture = new DataArrayTexture(data, side, side, LAYERS.length);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** One flat dot per layer: "leave the colour as it is, smooth and matt". */
function blank(values: readonly [number, number, number, number]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(LAYERS.flatMap(() => values));
}

export const createLibrary = (): LibraryUniforms => ({
  uColours: { value: stack(blank([188, 188, 188, 255]), 1, true, 1) },
  uReliefs: { value: stack(blank([128, 128, 235, 255]), 1, false, 1) },
});

export interface PictureReader {
  /** The pixels of some square pictures, one after another. */
  pixels(urls: string[], side: number): Promise<Uint8Array<ArrayBuffer>>;
}

/** Fills the library. Until then everything is plain, which is how it stays at the lowest quality. */
export async function loadLibrary(
  library: LibraryUniforms,
  reader: PictureReader,
  side: 512 | 1024,
  anisotropy: number,
): Promise<void> {
  const url = (name: string, kind: string) => `/materials/${name}${kind}${side === 512 ? "-small" : ""}.webp`;
  const [colours, reliefs] = await Promise.all(
    ["", "-relief"].map((kind) =>
      reader.pixels(
        LAYERS.map(([name]) => url(name, kind)),
        side,
      ),
    ),
  );
  for (const [uniform, data, colour] of [
    [library.uColours, colours, true],
    [library.uReliefs, reliefs, false],
  ] as const) {
    uniform.value.dispose();
    uniform.value = stack(data, side, colour, anisotropy);
  }
}

/**
 * `stuff(layer, place, dx, dy)` looks a material up at a place given in metres, with the derivatives of the
 * place (a wall jumps from one plane to another in the middle of a triangle).
 */
export const STUFF = /* glsl */ `
uniform sampler2DArray uColours, uReliefs;
const float SPANS[${LAYERS.length}] = float[](${LAYERS.map(([, span]) => span.toFixed(2)).join(", ")});
struct Stuff { vec3 gain; vec2 tilt; float rough; };
Stuff stuff(int which, vec2 place, vec2 dx, vec2 dy) {
  vec2 turn = vec2(1.0, -1.0) / SPANS[which];
  vec3 at = vec3(place * turn, float(which));
  vec4 relief = textureGrad(uReliefs, at, dx * turn, dy * turn);
  return Stuff(textureGrad(uColours, at, dx * turn, dy * turn).rgb * 2.0, relief.xy * 2.0 - 1.0, relief.b);
}
`;
