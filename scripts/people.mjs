/**
 * Turns the avatars of Microsoft's Rocketbox library (MIT) into the city's passers-by: light meshes at two
 * levels of detail, one picture each and their movements, all in public/people/.
 *
 *   node scripts/people.mjs [folder with the downloaded .fbx and .tga]
 *
 * The files come from https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars/Adults and
 * Assets/Animations). It only has to run again to change who walks around the city.
 */
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { AnimationMixer, Matrix4, Quaternion, Vector3 } from "three";

// The loader asks for pictures through the page; there is none here and they are read apart.
globalThis.window = globalThis.self = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");

const SOURCE = process.argv[2] ?? "pipeline/.cache/raw/people/files";
const OUT = "public/people";

/** Sex, number of the avatar and prefix of its pictures. */
const PEOPLE = [
  ...[1, 2, 5, 7, 8, 9, 13, 15].map((number) => ["Female", number]),
  ...[1, 2, 3, 6, 8, 11, 12, 14].map((number) => ["Male", number]),
];
/** Pictures per second kept of each movement: slow ones need fewer. */
const CLIPS = [
  { name: "walk", file: "walk_neutral_01", rate: 30, still: true },
  { name: "run", file: "run_neutral_01", rate: 30, still: true },
  { name: "idle", file: "idle_neutral_01", rate: 12, most: 9 },
  { name: "talk", file: "gestic_talk_neutral_01", rate: 12, most: 9 },
];
const SIDES = ["Clavicle", "UpperArm", "Forearm", "Hand", "Thigh", "Calf", "Foot", "Toe0"];
/** The bones that are kept, each after its parent. */
const BONES = [
  "Pelvis",
  "Spine",
  "Spine1",
  "Spine2",
  "Neck",
  "Head",
  ...["L", "R"].flatMap((s) => SIDES.map((b) => `${s}_${b}`)),
];
const DETAIL = [3400, 750];
/** Where the picture of the body, of the head and of the hair go in the one of the person, in pixels. */
const SHEET = { width: 1024, height: 512 };
const PLACES = [
  { name: "body", left: 0, top: 0, width: 512, height: 512 },
  { name: "head", left: 512, top: 0, width: 512, height: 256 },
  { name: "opacity", left: 512, top: 256, width: 512, height: 256 },
];

const read = (file) => {
  const bytes = fs.readFileSync(path.join(SOURCE, file));
  return new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
};
const boneOf = (root, name) => root.getObjectByName(`Bip01_${name}`);

/** The nearest bone that is kept: fingers move with the hand and the face with the head. */
function keptBone(bone) {
  for (let one = bone; one; one = one.parent) {
    const at = BONES.indexOf(one.name.replace("Bip01_", ""));
    if (at >= 0) return at;
  }
  return 0;
}

/** An uncompressed TGA as sharp wants it. */
function readTga(file) {
  const bytes = fs.readFileSync(path.join(SOURCE, file));
  const [width, height, channels] = [bytes.readUInt16LE(12), bytes.readUInt16LE(14), bytes[16] / 8];
  if (bytes[2] !== 2) throw new Error(`${file} is a compressed TGA`);
  const start = 18 + bytes[0];
  const pixels = Buffer.alloc(width * height * channels);
  const down = (bytes[17] & 32) !== 0;
  for (let y = 0; y < height; y++) {
    const from = start + (down ? y : height - 1 - y) * width * channels;
    for (let x = 0; x < width; x++) {
      const [a, b] = [from + x * channels, (y * width + x) * channels];
      pixels[b] = bytes[a + 2];
      pixels[b + 1] = bytes[a + 1];
      pixels[b + 2] = bytes[a];
      if (channels === 4) pixels[b + 3] = bytes[a + 3];
    }
  }
  return sharp(pixels, { raw: { width, height, channels } });
}

async function picture(prefix, name) {
  const parts = [];
  for (const { name: part, left, top, width, height } of PLACES) {
    const file = `${prefix}_${part}_color.tga`;
    // Who has short hair has it drawn on the head.
    if (!fs.existsSync(path.join(SOURCE, file))) continue;
    const image = readTga(file).resize(width, height, { fit: "fill", kernel: "lanczos3" });
    parts.push({ input: await image.ensureAlpha().png().toBuffer(), left, top });
  }
  await sharp({ create: { ...SHEET, channels: 4, background: { r: 60, g: 45, b: 35, alpha: 0 } } })
    .composite(parts)
    .webp({ quality: 80, alphaQuality: 70, effort: 6, exact: true })
    .toFile(path.join(OUT, `${name}.webp`));
}

/** The mesh with each different corner once: place (cm, z up), normal, uv in the sheet, four bones. */
function weld(mesh) {
  const { position, normal, uv, skinIndex, skinWeight } = mesh.geometry.attributes;
  const materials = [mesh.material].flat().map(({ name }) => PLACES.findIndex((p) => name.includes(p.name)));
  const kept = mesh.skeleton.bones.map(keptBone);
  const known = new Map();
  const corners = [];
  const index = [];
  const point = new Vector3();
  const slope = new Vector3();
  const slopes = new Matrix4().copy(mesh.bindMatrix);
  for (const { start, count, materialIndex } of mesh.geometry.groups) {
    const place = PLACES[materials[materialIndex]];
    for (let i = start; i < start + count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      slope.fromBufferAttribute(normal, i).transformDirection(slopes);
      const weights = new Map();
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i, k);
        const bone = kept[skinIndex.getComponent(i, k)];
        if (weight > 0) weights.set(bone, (weights.get(bone) ?? 0) + weight);
      }
      const [u, v] = [
        Math.min(Math.max(uv.getX(i), 0.002), 0.998),
        Math.min(Math.max(1 - uv.getY(i), 0.002), 0.998),
      ];
      const corner = {
        at: point.toArray(),
        normal: slope.toArray(),
        uv: [(place.left + u * place.width) / SHEET.width, (place.top + v * place.height) / SHEET.height],
        weights: [...weights].sort((a, b) => b[1] - a[1]),
      };
      const key = [
        ...corner.at.map((c) => c.toFixed(2)),
        ...corner.normal.map((c) => c.toFixed(1)),
        ...corner.uv.map((c) => c.toFixed(4)),
      ].join();
      if (!known.has(key)) known.set(key, corners.push(corner) - 1);
      index.push(known.get(key));
    }
  }
  return { corners, index: new Uint32Array(index) };
}

function simplify({ corners, index }, triangles) {
  const places = new Float32Array(corners.flatMap(({ at }) => at));
  const extras = new Float32Array(corners.flatMap(({ normal, uv }) => [...normal, ...uv]));
  const [less] = MeshoptSimplifier.simplifyWithAttributes(
    index, places, 3, extras, 5, [0.4, 0.4, 0.4, 1.2, 1.2], null, triangles * 3, 0.06, ["Prune"],
  ); // prettier-ignore
  // Only the corners that are left, in the order they are used.
  const order = new Map();
  const out = less.map((i) => (order.has(i) ? order.get(i) : order.set(i, order.size).get(i)));
  return { corners: [...order.keys()].map((i) => corners[i]), index: new Uint16Array(out) };
}

/** The arrays of the file, which is written like the world's (src/lib/world/format.ts). */
const arrays = {};
const pieces = [];
let length = 0;
const TYPES = new Map([
  [Int8Array, "int8"],
  [Uint8Array, "uint8"],
  [Int16Array, "int16"],
  [Uint16Array, "uint16"],
  [Float32Array, "float32"],
]);
function store(name, array) {
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  arrays[name] = [TYPES.get(array.constructor), length, array.length];
  pieces.push(bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4));
  length += Math.ceil(bytes.length / 4) * 4;
}

function storeMesh(name, { corners, index }) {
  const place = new Int16Array(corners.length * 4);
  const normal = new Int8Array(corners.length * 4);
  const uv = new Uint16Array(corners.length * 2);
  const bones = new Uint8Array(corners.length * 4);
  const weights = new Uint8Array(corners.length * 4);
  corners.forEach((corner, i) => {
    // From centimetres with z up to tenths of millimetre with y up, looking towards +z.
    const [x, y, z] = corner.at;
    const [nx, ny, nz] = corner.normal;
    place.set([x * 100, z * 100, -y * 100, 0].map(Math.round), i * 4);
    normal.set([nx * 127, nz * 127, -ny * 127, 0].map(Math.round), i * 4);
    uv.set(
      corner.uv.map((c) => Math.round(c * 65535)),
      i * 2,
    );
    const total = corner.weights.reduce((sum, [, weight]) => sum + weight, 0);
    let left = 255;
    corner.weights.slice(0, 4).forEach(([bone, weight], k) => {
      bones[i * 4 + k] = bone;
      weights[i * 4 + k] = Math.round((weight / total) * 255);
      left -= weights[i * 4 + k];
    });
    weights[i * 4] += left;
  });
  for (const [part, array] of Object.entries({ place, normal, uv, bones, weights, index }))
    store(`${name}.${part}`, array);
}

/** From the axes of the avatars (z up, looking at -y, centimetres) to the game's. */
const TO_GAME = new Matrix4().set(0.01, 0, 0, 0, 0, 0, 0.01, 0, 0, -0.01, 0, 0, 0, 0, 0, 1);

async function person([sex, number]) {
  const name = `${sex.toLowerCase()}-${number}`;
  const root = read(`${sex}_Adult_${String(number).padStart(2, "0")}.fbx`);
  let mesh;
  root.traverse((one) => (mesh = one.isSkinnedMesh ? one : mesh));
  const prefix = mesh.material[0].name.split("_")[0];
  await picture(prefix, name);
  const welded = weld(mesh);
  const levels = DETAIL.map((triangles) => simplify(welded, triangles));
  // Where each bone is when the mesh is as it was modelled, in the axes of the mesh.
  const rest = BONES.map((bone) => {
    const at = mesh.skeleton.bones.findIndex((one) => one.name === `Bip01_${bone}`);
    return new Matrix4().copy(mesh.skeleton.boneInverses[at]).invert();
  });
  console.log(
    name,
    prefix,
    welded.corners.length,
    "corners →",
    levels.map((l) => `${l.index.length / 3} triangles, ${l.corners.length} corners`).join("; "),
  );
  levels.forEach((level, i) => storeMesh(`${name}.${i}`, level));
  return { name, sex: sex === "Male" ? "m" : "f", rest };
}

/** The turn of every bone in every picture of a movement, seen from its parent, and where the hips are. */
function movement(sex, { name, file, rate, most = Infinity, still = false }) {
  const root = read(`${sex}_${file}.max.fbx`);
  const clip = root.animations.toSorted((a, b) => b.duration - a.duration)[0];
  const mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  const duration = Math.min(clip.duration, most);
  const frames = Math.round(duration * rate);
  const turns = new Int16Array(frames * BONES.length * 4);
  const hips = new Float32Array(frames * 3);
  const turn = new Quaternion();
  const parent = new Quaternion();
  const at = new Vector3();
  const track = [];
  for (let frame = 0; frame < frames; frame++) {
    mixer.setTime(Math.min(frame / rate, clip.duration - 1e-4));
    root.updateMatrixWorld(true);
    BONES.forEach((bone, k) => {
      const one = boneOf(root, bone);
      one.getWorldQuaternion(turn);
      const above = parentOf(k);
      if (above >= 0) turn.premultiply(boneOf(root, BONES[above]).getWorldQuaternion(parent).invert());
      turns.set(
        turn.toArray().map((c) => Math.round(c * 32767)),
        (frame * BONES.length + k) * 4,
      );
    });
    boneOf(root, "Pelvis").getWorldPosition(at);
    track.push(at.toArray());
  }
  // What is walked is taken out: the game moves the person.
  const span = clip.duration;
  mixer.setTime(clip.duration - 1e-4);
  root.updateMatrixWorld(true);
  const last = boneOf(root, "Pelvis").getWorldPosition(new Vector3());
  const first = new Vector3(...track[0]);
  const speed = still ? Math.hypot(last.x - first.x, last.z - first.z) / span / 100 : 0;
  track.forEach(([x, y, z], frame) => {
    const share = frame / rate / span;
    const [sx, sz] = still ? [(last.x - first.x) * share, (last.z - first.z) * share] : [0, 0];
    hips.set([x - first.x - sx, y, z - first.z - sz], frame * 3);
  });
  console.log(sex, name, frames, "pictures,", speed.toFixed(2), "m/s");
  store(`${sex}.${name}.turns`, turns);
  store(`${sex}.${name}.hips`, hips);
  return { name, rate, frames, speed };
}

const parentOf = (k) => {
  const name = BONES[k];
  if (name === "Pelvis") return -1;
  const [side, part] = name.includes("_") ? name.split("_") : ["", name];
  const above = {
    Spine: "Pelvis",
    Spine1: "Spine",
    Spine2: "Spine1",
    Neck: "Spine2",
    Head: "Neck",
    Clavicle: "Neck",
    UpperArm: "Clavicle",
    Forearm: "UpperArm",
    Hand: "Forearm",
    Thigh: "Spine",
    Calf: "Thigh",
    Foot: "Calf",
    Toe0: "Foot",
  }[part];
  return BONES.indexOf(SIDES.includes(above) ? `${side}_${above}` : above);
};

fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
const people = [];
for (const one of PEOPLE) people.push(await person(one));
const moves = Object.fromEntries(["m", "f"].map((sex) => [sex, CLIPS.map((clip) => movement(sex, clip))]));
store("rests", new Float32Array(people.flatMap(({ rest }) => rest.flatMap((matrix) => matrix.toArray()))));
const meta = {
  toGame: TO_GAME.toArray(),
  parents: BONES.map((_, k) => parentOf(k)),
  levels: DETAIL.length,
  people: people.map(({ name, sex }) => ({ name, sex })),
  moves,
};
const text = JSON.stringify({ arrays, meta });
const head = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
const start = Buffer.alloc(4);
start.writeUInt32LE(head.length);
const file = gzipSync(Buffer.concat([start, head, ...pieces]), { level: 9 });
fs.writeFileSync(path.join(OUT, "people.bin"), file);
console.log(`people.bin ${(file.length / 1e6).toFixed(2)} MB`);
