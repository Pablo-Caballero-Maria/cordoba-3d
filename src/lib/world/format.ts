/**
 * Reads the world's files (public/world), written by pipeline/src/cordoba_pipeline/tiles.py: gzip of
 * the length of a JSON header, the header and typed arrays aligned to 4 bytes.
 */

const TYPES = {
  int8: Int8Array,
  uint8: Uint8Array,
  int16: Int16Array,
  uint16: Uint16Array,
  int32: Int32Array,
  uint32: Uint32Array,
  float32: Float32Array,
} as const;

type TypeName = keyof typeof TYPES;
export type WorldArray = InstanceType<(typeof TYPES)[TypeName]>;

interface Header<Meta> {
  arrays: Record<string, [type: TypeName, offset: number, length: number]>;
  meta: Meta;
}

export interface Unpacked<Meta> {
  arrays: Record<string, WorldArray>;
  meta: Meta;
}

/** The arrays of an already decompressed file, as views of its buffer. */
export function parse<Meta = unknown>(buffer: ArrayBuffer): Unpacked<Meta> {
  const size = new DataView(buffer).getUint32(0, true);
  const text = new TextDecoder().decode(new Uint8Array(buffer, 4, size));
  const header = JSON.parse(text) as Header<Meta>;
  const start = 4 + size;
  const arrays: Record<string, WorldArray> = {};
  for (const [name, [type, offset, length]] of Object.entries(header.arrays)) {
    arrays[name] = new TYPES[type](buffer, start + offset, length);
  }
  return { arrays, meta: header.meta };
}

export async function gunzip(data: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  return new Response(data.pipeThrough(new DecompressionStream("gzip") as never)).arrayBuffer();
}

/** Downloads and reads one of the world's files. */
export async function load<Meta = unknown>(url: string, signal?: AbortSignal): Promise<Unpacked<Meta>> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  return parse<Meta>(await gunzip(response.body));
}
