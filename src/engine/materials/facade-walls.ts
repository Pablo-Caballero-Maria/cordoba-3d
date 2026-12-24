/** The GLSL that draws a wall: what it is made of, and the windows, balconies, doors and shops in it. */
import { BANDS, Extra, Hang } from "@/lib/world/measures";
import { GRID_DECIDES, OPENED } from "@/lib/world/mesh";
import { Bay, LAYOUTS, PARAPET } from "@/lib/world/openings";
import { Face, Material, Style, Trait } from "@/lib/world/styles";
import { layer } from "./library";
import { PAINTED } from "./paint";

const hole = (which: "window" | "balcony"): string =>
  LAYOUTS.map((l) => `vec3(${l[which].map((v) => v.toFixed(2)).join(", ")})`).join(", ");
const numbers = (which: "bay" | "depth"): string => LAYOUTS.map((l) => l[which].toFixed(2)).join(", ");

export const WALLS = /* glsl */ `
const vec3 WINDOWS[${LAYOUTS.length}] = vec3[](${hole("window")});
const vec3 BALCONIES[${LAYOUTS.length}] = vec3[](${hole("balcony")});
const float DEPTHS[${LAYOUTS.length}] = float[](${numbers("depth")});

// How much a pixel is inside a shape, from its signed distance and the size of the pixel.
float inside(float d, float w) { return clamp(0.5 - d / max(w, 1e-4), 0.0, 1.0); }

// What a point of a wall looks like. The normal goes along the wall, up and out of it.
struct Skin { vec3 colour; float rough; float metal; vec3 glow; vec3 normal; };

// Its usual window: the distance to the next one, its width, height and sill, if somebody has measured it.
struct Look {
  vec3 wall; vec3 trim; vec3 door; vec3 metal; int stuff; float plinth; int terraces; int traits;
  vec4 usual; float barred; float ledge;
};

${PAINTED}

Look lookOf(int owner, int style) {
  if (owner < 0) {
    vec3 stone = srgb(vec3(198, 170, 126));
    vec3 plain = painted(vec3(230, 223, 210));
    bool rock = style == ${Style.Ashlar} || style == ${Style.Stone};
    return Look(rock ? stone : plain, plain * 0.8, srgb(vec3(92, 60, 38)), srgb(vec3(40, 38, 36)),
      rock ? ${Material.Ashlar} : ${Material.Plaster}, 0.0, 0, 0, vec4(0.0), 0.0, 0.0);
  }
  ivec2 at = ivec2((owner % 64) * 6, owner / 64);
  vec4 t[6];
  for (int i = 0; i < 6; i++) t[i] = texelFetch(uLooks, at + ivec2(i, 0), 0) * 255.0;
  return Look(painted(t[0].rgb), painted(t[1].rgb), srgb(t[2].rgb), srgb(t[3].rgb), int(t[0].a + 0.5), t[1].a * 0.1,
    int(t[2].a + 0.5), int(t[3].a + 0.5), t[4] * 0.05, t[5].r / 255.0, t[1].a * 0.1);
}

// Four bytes of one of the records of lib/world/measures.ts, and two numbers of 16 bits in them.
vec4 piece(int record, int i) {
  record += i / 4;
  return floor(texelFetch(uMeasures, ivec2((record % 64) * 4 + i % 4, record / 64), 0) * 255.0 + 0.5);
}
vec2 pair(vec4 b) { return vec2(b.r + b.g * 256.0, b.b + b.a * 256.0) * 0.01; }

// Paints a wall as it is at some height, from its bands of colour.
void repaint(inout Look look, int record, float y, float w) {
  float before = 0.0;
  look.plinth = look.ledge = 0.0;
  for (int i = 0; i < ${BANDS}; i++) {
    vec2 tops = pair(piece(record + 2, i / 2));
    float top = i % 2 == 0 ? tops.x : tops.y;
    if (top <= 0.0) break;
    vec4 paint = piece(record, i);
    float share = i == 0 ? 1.0 : inside(before - y, w);
    look.wall = mix(look.wall, painted(paint.rgb), share);
    if (share > 0.5) look.stuff = int(paint.a);
    if (i == 0 && top < 1.8) look.ledge = top;
    before = top;
  }
}

// The same as luck() in lib/world/openings.ts.
float luck(uint seed, int col, int level, uint turn) {
  uint h = seed * 374761393u + uint(col) * 668265263u + uint(level) * 2246822519u + turn * 3266489917u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  h = h ^ (h >> 16u);
  return float(h & 65535u) / 65535.0;
}

float box(vec2 p, vec2 centre, vec2 size, vec2 w) {
  vec2 d = abs(p - centre) - size * 0.5;
  return inside(d.x, w.x) * inside(d.y, w.y);
}
float arch(vec2 p, vec2 centre, vec2 size, vec2 w) {
  float r = size.x * 0.5, spring = centre.y + size.y * 0.5 - r;
  float straight = box(p, vec2(centre.x, (centre.y - size.y * 0.5 + spring) * 0.5), vec2(size.x, spring - centre.y + size.y * 0.5), w);
  float curve = inside(length(p - vec2(centre.x, spring)) - r, max(w.x, w.y)) * step(spring, p.y);
  return max(straight, curve);
}
float lines(float x, float gap, float thick, float w) {
  float d = abs(fract(x / gap + 0.5) - 0.5) * gap - thick * 0.5;
  return mix(inside(d, w), thick / gap, smoothstep(gap * 0.35, gap * 0.9, w));
}

void coat(inout Skin skin, int which, vec2 p, vec2 dx, vec2 dy, float bump) {
  #ifdef RICH
  Stuff s = stuff(which, p, dx, dy);
  skin.colour *= s.gain;
  skin.rough = s.rough;
  skin.normal = normalize(vec3(skin.normal.xy + s.tilt * bump, skin.normal.z));
  #endif
}

void blend(inout Skin under, Skin over, float share) {
  under.colour = mix(under.colour, over.colour, share);
  under.rough = mix(under.rough, over.rough, share);
  under.metal = mix(under.metal, over.metal, share);
  under.glow = mix(under.glow, over.glow, share);
  under.normal = normalize(mix(under.normal, over.normal, share));
}

// The bare wall: its material, its plinth and the marks of the weather.
Skin bare(Look look, vec2 p, vec2 dx, vec2 dy, vec2 w, float body, bool street, uint seed) {
  Skin skin = Skin(look.wall, 0.92, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  vec2 q = p + vec2(float(seed % 97u), float(seed % 31u)) * 0.37;
  if (look.stuff == ${Material.Brick}) coat(skin, ${layer("brick")}, p, dx, dy, 0.9);
  else if (look.stuff == ${Material.Ashlar}) coat(skin, ${layer("ashlar")}, p, dx, dy, 0.9);
  else if (look.stuff == ${Material.Concrete}) coat(skin, ${layer("concrete")}, q, dx, dy, 0.6);
  else if (look.stuff == ${Material.Tile}) {
    skin.colour *= 1.0 - 0.3 * max(lines(p.x, 0.3, 0.012, w.x), lines(p.y, 0.3, 0.012, w.y));
    skin.rough = 0.35;
  } else if (look.stuff == ${Material.Sheet}) {
    float wave = sin(p.x * 6.2832 / 0.25);
    float near_ = 1.0 - smoothstep(0.06, 0.16, w.x);
    skin.colour *= 0.94 + 0.08 * wave * near_;
    skin.normal = normalize(vec3(cos(p.x * 6.2832 / 0.25) * 0.5 * near_, 0.0, 1.0));
    skin.rough = 0.5;
    skin.metal = 0.25;
  } else coat(skin, ${layer("plaster")}, q, dx, dy, 0.8);
  // Streaks that come down from the cornice and damp that comes up from the street.
  float streak = noise2(vec2(q.x * 2.7, q.y * 0.16)) * 0.6 + noise2(vec2(q.x * 9.0, q.y * 0.5)) * 0.4;
  float stain = noise2(q * 0.45) * 0.6 + noise2(q * 1.6) * 0.4;
  skin.colour *= 1.0 - 0.16 * smoothstep(0.45, 0.95, streak) * (0.4 + 0.6 * smoothstep(body - 3.0, body, p.y));
  skin.colour *= 0.95 + 0.09 * stain;
  if (look.plinth > 0.05 && street) {
    float under_ = inside(p.y - look.plinth, w.y);
    skin.colour = mix(skin.colour, look.trim * (0.92 + 0.12 * stain), under_);
  }
  if (look.ledge > 0.05 && street) {
    float lip = inside(abs(p.y - look.ledge + 0.02) - 0.02, w.y);
    skin.colour *= 1.0 - 0.22 * inside(abs(p.y - look.ledge - 0.012) - 0.012, w.y);
    skin.normal = normalize(skin.normal + vec3(0.0, lip * 0.7, 0.0));
  }
  float damp = smoothstep(0.9, 0.0, p.y + (stain - 0.5) * 0.7);
  skin.colour *= mix(1.0, 0.74, damp * 0.8);
  return skin;
}

// Where the eye that enters a hole at p ends: x, y and how deep; and which side it touches (0 is the back).
vec3 sink(vec2 p, vec2 low, vec2 high, float deep, vec3 ray, out int side) {
  vec2 run = ray.xy / max(-ray.z, 0.02) * deep;
  vec2 limit = mix(low, high, step(0.0, run));
  vec2 share = (limit - p) / (run + sign(run) * 1e-5 + step(abs(run), vec2(1e-6)) * 1e-5);
  float first = min(share.x, share.y);
  side = first >= 1.0 ? 0 : share.x < share.y ? (run.x > 0.0 ? 1 : 2) : (run.y > 0.0 ? 3 : 4);
  first = clamp(first, 0.0, 1.0);
  return vec3(p + run * first, deep * first);
}
const vec3 SIDES[5] = vec3[](vec3(0, 0, 1), vec3(-1, 0, 0), vec3(1, 0, 0), vec3(0, -1, 0), vec3(0, 1, 0));

// Whether the sun reaches a point inside a hole. The shadow maps are too coarse to know.
float sunlit(vec3 at, vec2 low, vec2 high, vec3 sun) {
  if (sun.z < 0.03) return 1.0;
  vec2 out_ = at.xy + sun.xy / sun.z * at.z;
  vec2 soft = vec2(0.01 + at.z * 0.03);
  vec2 in_ = smoothstep(low - soft, low + soft, out_) * smoothstep(high + soft, high - soft, out_);
  return in_.x * in_.y;
}

// What a pane reflects: the houses in front and, above them, the sky.
vec3 mirrored(vec3 ray, vec3 normal) {
  vec3 back = reflect(ray, normal);
  float fresnel = 0.09 + 0.7 * pow(1.0 - clamp(-dot(ray, normal), 0.0, 1.0), 4.0);
  vec3 front = uSkyColour * vec3(0.42, 0.37, 0.3);
  return mix(front, uSkyColour, smoothstep(0.02, 0.3, back.y + 0.12 * noise2(back.xz * 5.0))) * fresnel;
}

// A room behind a pane: curtains, or the dark.
void room(inout Skin skin, vec2 p, vec2 low, vec2 high, vec3 ray, float chance, float other, vec2 w) {
  vec2 q = p + ray.xy / max(-ray.z, 0.1) * 0.22;
  float x = clamp((q.x - low.x) / (high.x - low.x), 0.0, 1.0);
  float drawn = chance < 0.35 ? 1.0 : chance < 0.75 ? step(abs(x - 0.5), 0.5) * step(0.5 - other * 0.4, abs(x - 0.5)) : 0.0;
  float fold = 0.75 + 0.25 * sin(q.x * 55.0 + sin(q.y * 2.0) * 1.5) * (1.0 - smoothstep(0.02, 0.08, w.x));
  vec3 cloth = mix(vec3(0.62, 0.58, 0.5), vec3(0.75, 0.74, 0.72), other) * fold * 0.4;
  vec3 dark = vec3(0.022, 0.021, 0.02) * (1.0 + 2.0 * smoothstep(high.y, low.y, q.y));
  skin.colour = mix(dark, cloth, drawn);
  float on = step(0.6, fract(chance * 7.3 + other));
  vec3 lamp = mix(vec3(1.0, 0.6, 0.27), vec3(1.0, 0.84, 0.62), other);
  skin.glow = lamp * on * uNight * mix(0.35, 0.8, drawn) * fold;
}

// Frames, panes and blinds, on a plane inside a hole.
Skin panes(vec2 p, vec2 low, vec2 high, vec3 ray, vec3 frame, float blind, vec3 slats, float chance, float other, vec2 w) {
  Skin skin = Skin(frame, 0.55, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  vec2 size = high - low, middle = (low + high) * 0.5;
  float leaves = size.x > 2.4 ? 3.0 : size.x > 0.85 ? 2.0 : 1.0;
  float leaf = size.x / leaves;
  float col = clamp(floor((p.x - low.x) / leaf), 0.0, leaves - 1.0);
  vec2 centre = vec2(low.x + (col + 0.5) * leaf, middle.y);
  float glass = box(p, centre, vec2(leaf - 0.11, size.y - 0.13), w);
  if (size.y > 1.9) glass *= 1.0 - box(p, vec2(centre.x, low.y + 0.42), vec2(leaf, 0.08), w);
  // The edges of the frame catch the light.
  vec2 d = abs(p - centre) - vec2(leaf - 0.11, size.y - 0.13) * 0.5;
  skin.colour *= 1.0 - 0.45 * inside(abs(max(d.x, d.y) - 0.012) - 0.012, max(w.x, w.y));
  Skin pane = Skin(vec3(0.03), 0.12, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  room(pane, p, low, high, ray, chance, other, w);
  pane.glow += mirrored(ray, vec3(0.0, 0.0, 1.0));
  blend(skin, pane, glass);
  if (blind > 0.02) {
    float down = high.y - blind * size.y;
    float covered = inside(down - p.y, w.y);
    Skin roll = Skin(slats * (0.86 + 0.16 * lines(p.y, 0.055, 0.03, w.y)), 0.75, 0.0, vec3(0.0), vec3(0.0, 0.25 * cos(p.y * 114.0) * (1.0 - smoothstep(0.015, 0.04, w.y)), 1.0));
    roll.normal = normalize(roll.normal);
    blend(skin, roll, covered);
    skin.colour *= 1.0 - 0.35 * inside(abs(p.y - down + 0.03) - 0.03, w.y);
  }
  return skin;
}

// A wooden door of two leaves with panels, or the glass and metal one of a block.
Skin door(vec2 p, vec2 low, vec2 high, vec3 ray, Look look, bool block, vec2 dx, vec2 dy, vec2 w) {
  vec2 size = high - low;
  if (block) {
    Skin skin = panes(p, low, high, ray, look.door, 0.0, vec3(1.0), 0.9, 0.6, w);
    skin.glow += vec3(1.0, 0.86, 0.62) * uNight * 0.35;
    return skin;
  }
  Skin skin = Skin(look.door, 0.62, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  coat(skin, ${layer("planks")}, p, dx, dy, 0.6);
  skin.rough = 0.6;
  float leaf = size.x * 0.5;
  float col = step(low.x + leaf, p.x);
  float cx = low.x + (col + 0.5) * leaf;
  for (int i = 0; i < 3; i++) {
    float share = (float(i) + 0.5) / 3.0;
    vec2 centre = vec2(cx, low.y + size.y * share), half_ = vec2(leaf - 0.2, size.y / 3.0 - 0.2) * 0.5;
    vec2 d = abs(p - centre) - half_;
    float edge = inside(abs(max(d.x, d.y)) - 0.018, max(w.x, w.y));
    skin.normal = normalize(skin.normal + vec3(sign(p.x - centre.x) * step(d.y, d.x), sign(p.y - centre.y) * step(d.x, d.y), 0.0) * edge * 0.7);
    skin.colour *= 1.0 - 0.25 * edge;
  }
  skin.colour *= 1.0 - 0.7 * inside(abs(p.x - low.x - leaf) - 0.008, w.x);
  float knob = inside(length(p - vec2(low.x + leaf + 0.09, low.y + 1.05)) - 0.035, max(w.x, w.y));
  skin.colour = mix(skin.colour, vec3(0.45, 0.3, 0.1), knob);
  skin.metal = knob * 0.8;
  return skin;
}

// The door of a garage: the slats of a shutter, or the boards of a wooden one.
Skin garage(vec2 p, vec2 low, vec2 high, vec3 paint, float other, vec2 dx, vec2 dy, vec2 w) {
  Skin skin = Skin(paint, 0.6, 0.15, vec3(0.0), vec3(0.0, 0.0, 1.0));
  bool wood = paint.r > 1.5 * paint.b;
  if (wood) {
    coat(skin, ${layer("planks")}, p, dx, dy, 0.6);
    skin.metal = 0.0;
  }
  float gap = wood ? 0.6 : other < 0.6 ? 0.1 : 0.5;
  float fine = 1.0 - smoothstep(gap * 0.25, gap * 0.6, w.y);
  skin.colour *= 1.0 - 0.3 * lines(p.y - low.y, gap, 0.02, w.y);
  skin.normal = normalize(skin.normal + vec3(0.0, 0.35 * cos((p.y - low.y) * 6.2832 / gap) * fine * step(gap, 0.2), 0.0));
  if (wood) skin.colour *= 1.0 - 0.6 * inside(abs(p.x - (low.x + high.x) * 0.5) - 0.01, w.x);
  return skin;
}

// The window of a shop, with its room behind.
Skin shop(vec2 p, vec2 low, vec2 high, vec3 ray, float chance, float other, vec3 metal, vec2 w) {
  Skin skin = Skin(metal, 0.5, 0.2, vec3(0.0), vec3(0.0, 0.0, 1.0));
  if (chance > 0.8) {
    skin.colour = vec3(0.36, 0.36, 0.35) * (0.8 + 0.2 * lines(p.y, 0.11, 0.05, w.y));
    skin.normal = normalize(vec3(0.0, 0.45 * cos(p.y * 57.0) * (1.0 - smoothstep(0.03, 0.08, w.y)), 1.0));
    return skin;
  }
  float third = (high.x - low.x) / 3.0;
  float glass = box(p, vec2((low.x + high.x) * 0.5, (low.y + high.y) * 0.5 + 0.12), vec2(high.x - low.x - 0.1, high.y - low.y - 0.34), w);
  glass *= 1.0 - inside(abs(p.x - low.x - third * (other < 0.5 ? 1.0 : 2.0)) - 0.03, w.x);
  int side;
  vec3 at = sink(p, low, high + vec2(0.0, 0.3), 2.6, ray, side);
  vec3 tone = mix(vec3(0.5, 0.46, 0.4), vec3(0.3 + 0.4 * other, 0.4, 0.7 - 0.4 * other), 0.25);
  // Shelves with things of different widths, and some others standing behind the pane.
  vec2 rack = vec2(at.x * 5.0, at.y * 2.6);
  float tall_ = 0.35 + 0.5 * hash2(floor(rack) + chance * 60.0);
  float goods = step(fract(rack.y), tall_) * step(0.12, fract(rack.x)) * (0.35 + 0.65 * hash2(floor(rack) + 7.0));
  vec3 inner = side == 0 ? tone * (0.3 + 0.75 * goods) : side == 3 ? vec3(0.8) : side == 4 ? vec3(0.22, 0.19, 0.16) : tone * 0.6;
  vec2 near_ = p + ray.xy / max(-ray.z, 0.1) * 0.45;
  float stand = floor(near_.x * 2.6);
  float luck = hash2(vec2(stand, chance * 90.0));
  float shown = step(0.45, luck) * step(near_.y - low.y, 0.3 + luck * 0.75) * step(abs(fract(near_.x * 2.6) - 0.5), 0.2 + 0.2 * luck);
  inner = mix(inner, mix(tone, vec3(0.25 + 0.5 * hash2(vec2(stand, 3.0)), 0.36, 0.3 + 0.3 * other), 0.45) * (0.5 + 0.5 * luck), shown);
  Skin pane = Skin(inner * 0.16, 0.1, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
  pane.glow = inner * mix(0.06, 0.85, uNight) * vec3(1.0, 0.88, 0.7) + mirrored(ray, vec3(0.0, 0.0, 1.0));
  blend(skin, pane, glass);
  return skin;
}

float bars(vec2 p, vec2 low, vec2 high, float gap, vec2 w) {
  float up = lines(p.x - low.x, gap, 0.018, w.x);
  float across = max(max(inside(abs(p.y - high.y + 0.02) - 0.022, w.y), inside(abs(p.y - low.y - 0.06) - 0.015, w.y)), 0.0);
  return max(up, across) * box(p, (low + high) * 0.5, high - low, w);
}

Skin wall(vec2 p, vec2 dx, vec2 dy, vec3 ray, vec3 sun, float away) {
  int style = int(vLook.x + 0.5), face = int(vGrid.x + 0.5), bays = int(vGrid.y + 0.5);
  float height = vSize.x, wide = vSize.y, floors = max(vLook.z, 1.0);
  vec2 w = max(abs(dx) + abs(dy), vec2(1e-3));
  int owner = int(vOwner.x + 0.5) - 1, opening = int(vOwner.y + 0.5), hang = int(vOwner.z + 0.5) - 1;
  int paint = int(vOwner.w + 0.5) - 1;
  uint seed = uint(vLook.y + 0.5) + uint(max(owner, 0)) * 256u + uint(wide / 0.05 + 0.5) * 7919u;
  Look look = lookOf(owner, style);
  if (paint >= 0) repaint(look, paint, p.y, w.y);
  bool street = face == ${Face.Street};

  if (style == ${Style.Hedge}) {
    float leaf = noise2((vPlace.xz + vPlace.y) * 9.0) * 0.6 + noise2(vPlace.xy * 21.0) * 0.4;
    vec3 tilt = vec3(noise2(vPlace.xy * 17.0) - 0.5, noise2(vPlace.zy * 17.0 + 9.0) - 0.5, 0.7);
    return Skin(mix(srgb(vec3(38, 58, 30)), srgb(vec3(108, 134, 62)), leaf * leaf * 1.4), 0.9, 0.0, vec3(0.0), normalize(tilt));
  }
  if (style == ${Style.Fence}) {
    float rail = max(lines(p.x, 0.14, 0.03, w.x), lines(p.y + 0.1, 0.75, 0.05, w.y));
    if (rail < 0.35 && max(w.x, w.y) < 0.12) discard;
    if (max(w.x, w.y) >= 0.12 && hash2(gl_FragCoord.xy) > 0.4) discard;
    return Skin(srgb(vec3(62, 68, 64)), 0.5, 0.3, vec3(0.0), vec3(0.0, 0.0, 1.0));
  }

  bool flat_ = vTint.w < 0.5 || vTint.w > 3.5;
  float body = flat_ && height > 4.1 ? height - ${PARAPET.toFixed(2)} : height;
  float storey = body / floors;
  // The gables and the steps of a roof have no height of their own: they are bare.
  if (style == ${Style.Glass} && height > 0.1) {
    vec2 g = vec2(1.5, storey * 0.5);
    float frame = max(lines(p.x, g.x, 0.08, w.x), lines(p.y, g.y, 0.1, w.y));
    vec2 cell = floor(p / g);
    float pane = hash2(cell + float(seed % 89u));
    Skin skin = Skin(srgb(vec3(38, 56, 66)) * (0.6 + 0.5 * pane), 0.08, 0.3, mirrored(ray, normalize(vec3((pane - 0.5) * 0.02, 0.0, 1.0))) * 1.6, vec3(0.0, 0.0, 1.0));
    // Offices at night: whole floors are lit or dark, few rooms are left on, and the lamps are on the ceiling.
    // Panes smaller than a pixel show the light they give on average, or they would flicker.
    float floorOn = hash2(vec2(floor(p.y / storey) * 3.7, float(seed % 97u)));
    float room = hash2(vec2(floor(p.x / 4.5) + 31.0, floor(p.y / storey) + float(seed % 53u)));
    float on = step(0.86 - 0.42 * step(0.72, floorOn), room) * mix(0.55, 1.0, pane);
    float ceiling = mix(0.35, 1.0, smoothstep(0.1, 0.95, fract(p.y / storey)));
    float fine = 1.0 - smoothstep(0.4, 1.2, max(w.x / 4.5, w.y / storey));
    skin.glow += mix(vec3(1.0, 0.8, 0.55), vec3(0.95, 0.95, 0.9), step(0.7, room)) * uNight * 0.34
      * mix(0.17, on * ceiling, fine);
    blend(skin, Skin(look.wall, 0.45, 0.4, vec3(0.0), vec3(0.0, 0.0, 1.0)), frame);
    return skin;
  }

  Skin skin = bare(look, p, dx, dy, w, body, street, seed);
  if (opening == ${GRID_DECIDES}) {
    if (bays == 0 || height < 2.4 || p.y > body || p.y < 0.0) return skin;
  } else if (opening < ${OPENED} && hang < 0) return skin;

  bool block = style == ${Style.Brick} || style == ${Style.Modern};
  float level = clamp(floor(p.y / storey), 0.0, floors - 1.0);
  float cell = wide / float(max(bays, 1));
  int col = clamp(int(p.x / cell), 0, max(bays - 1, 0)), up = int(level);
  vec2 q = vec2(p.x - (float(col) + 0.5) * cell, p.y - level * storey);
  vec2 low = vec2(0.0), high = vec2(0.0);
  float chance = luck(seed, col, up, 2u), other = luck(seed, col, up, 3u);
  int kind = ${Bay.None};
  // What closes it: a shutter, how much of it is down, or a door. And the moulding around it.
  bool framed = (look.traits & ${Trait.Framed}) != 0, barred = false, leaves = false;
  vec3 slats = mix(vec3(0.68, 0.64, 0.55), vec3(0.74, 0.73, 0.7), chance);
  float drop = (look.traits & ${Trait.Blinds}) != 0 ? pow(other, 1.7) * 0.95 : 0.0;

  if (opening >= ${OPENED}) {
    // Somebody measured it in a photograph.
    int record = opening - ${OPENED};
    vec2 from = pair(piece(record, 0)), size = pair(piece(record, 1));
    vec4 b = piece(record, 2), c = piece(record, 3);
    int head = int(b.r);
    kind = head & 15;
    q = vec2(p.x - from.x - size.x * 0.5, p.y);
    low = vec2(-size.x * 0.5, from.y);
    high = vec2(size.x * 0.5, from.y + size.y);
    chance = luck(seed, record & 4095, 0, 2u);
    other = luck(seed, record & 4095, 0, 3u);
    framed = (head & ${Extra.Framed}) != 0;
    barred = (head & ${Extra.Bars}) != 0;
    leaves = (head & ${Extra.Leaves}) != 0;
    drop = b.g / 255.0;
    vec3 seen = srgb(vec3(b.ba, c.r));
    if (framed) look.trim = srgb(c.gba);
    if (kind != ${Bay.Window}) {
      look.door = seen;
      // The doors of grey metal have panes.
      block = max(seen.r, max(seen.g, seen.b)) < 1.35 * min(seen.r, min(seen.g, seen.b)) + 0.004;
    } else if (drop > 0.9) {
      slats = seen;
      if (leaves) look.door = seen;
    }
  } else if (opening == ${GRID_DECIDES}) {
    // What opens here: the same rules as bayKind() and holeOf() in lib/world/openings.ts.
    kind = ${Bay.Window};
    if (up == 0) {
      if (col == int(vGrid.z + 0.5)) kind = ${Bay.Door};
      else if (col == int(vGrid.w + 0.5) || (street && (look.traits & ${Trait.Shops}) != 0 && wide > 3.5)) kind = ${Bay.Shop};
    } else if (street || block) {
      if (look.terraces > 0 && wide > 5.0 && (col + int(seed % uint(look.terraces))) % look.terraces == 0) kind = ${Bay.Terrace};
      else if (street && (style == ${Style.Arcaded} || ((look.traits & ${Trait.Balconies}) != 0 && luck(seed, col, up, 1u) < 0.72))) kind = ${Bay.Balcony};
    }
    bool known = look.usual.x > 0.0;
    vec3 size = kind == ${Bay.Balcony} ? BALCONIES[style] : WINDOWS[style];
    if (known) size = kind == ${Bay.Balcony} ? vec3(look.usual.y, max(look.usual.z, 2.1), 0.1) : look.usual.yzw;
    float most = cell - 0.4;
    if (kind == ${Bay.Terrace}) size = vec3(cell - 0.36, storey - 0.42, 0.1);
    else if (kind == ${Bay.Shop}) size = vec3(cell - 0.5, min(storey - 0.85, 2.75), 0.06);
    else if (kind == ${Bay.Door}) size = vec3(min(block ? 2.0 : 1.5, most), min(storey - 0.45, 2.65), 0.02);
    else {
      float low_ = min(size.z, max(storey - size.y - 0.35, 0.1));
      size = vec3(min(size.x, most), min(size.y, storey - 0.3 - low_), low_);
    }
    if (style == ${Style.Industrial} && kind == ${Bay.Window}) size.z = storey - 1.6;
    if (size.x < 0.35 || size.y < 0.4) return skin;
    barred = kind == ${Bay.Window} && street && (up == 0 ? (look.traits & ${Trait.Grilles}) != 0 : known && luck(seed, col, up, 4u) < look.barred);
    low = vec2(-size.x * 0.5, size.z);
    high = vec2(size.x * 0.5, size.z + size.y);
  }
  vec2 size = high - low, centre = (low + high) * 0.5;
  bool arched = style == ${Style.Stone};

  // The moulding around it, and the sill.
  framed = framed && kind != ${Bay.Terrace} && kind != ${Bay.Shop} && kind != ${Bay.None};
  if (framed || (kind == ${Bay.Door} && opening == ${GRID_DECIDES}) || (arched && kind != ${Bay.None})) {
    float band = kind == ${Bay.Door} ? 0.2 : 0.14;
    vec2 d = abs(q - centre) - size * 0.5;
    float around = max(d.x, d.y);
    float ring = arched ? arch(q, centre + vec2(0.0, 0.1), size + 0.34, w) : box(q, centre + vec2(0.0, band * 0.5), size + vec2(band * 2.0, band), w);
    skin.colour = mix(skin.colour, look.trim * (0.94 + 0.08 * noise2(p * 3.0)), ring);
    if (!arched) {
      float edge = inside(abs(around - band) - 0.014, max(w.x, w.y)) * step(low.y - 0.01, q.y);
      skin.normal = normalize(skin.normal + vec3(sign(q.x) * step(d.y, d.x), sign(q.y - centre.y) * step(d.x, d.y), 0.0) * edge * 0.8);
    }
  } else if (kind == ${Bay.Window}) {
    float sill = box(q, vec2(0.0, low.y - 0.04), vec2(size.x + 0.16, 0.07), w);
    skin.colour = mix(skin.colour, mix(look.wall, vec3(0.62, 0.58, 0.52), 0.5), sill);
    skin.normal = normalize(skin.normal + vec3(0.0, sill * 0.5, 0.0));
    skin.colour *= 1.0 - 0.18 * box(q, vec2(0.0, low.y - 0.13), vec2(size.x + 0.16, 0.1), w);
  }

  float open_ = kind == ${Bay.None} ? 0.0 : arched ? arch(q, centre, size, w) : box(q, centre, size, w);
  if (open_ > 0.002) {
    float deep = kind == ${Bay.Terrace} ? 1.15 : kind == ${Bay.Shop} ? 0.22 : kind == ${Bay.Door} || kind == ${Bay.Garage} ? 0.28 : DEPTHS[style];
    vec2 inner = clamp(q, low + 0.002, high - 0.002);
    #ifdef RICH
    int side;
    vec3 at = sink(inner, low, high, deep, ray, side);
    float lit = mix(1.0, mix(0.42, 1.0, sunlit(at, low, high, sun)), uSunshine);
    #else
    int side = 0;
    vec3 at = vec3(inner, 0.0);
    float lit = 0.8;
    #endif
    float corner = min(min(at.x - low.x, high.x - at.x), min(at.y - low.y, high.y - at.y));
    float dim = mix(0.62, 1.0, smoothstep(0.0, 0.05 + deep * 0.6, side == 0 ? corner : deep - at.z));
    vec3 frame = block || style == ${Style.Villa} ? mix(look.metal, vec3(0.7), 0.25) : look.door;
    Skin back;
    if (side > 0) {
      back = Skin(look.wall * (kind == ${Bay.Terrace} && side == 4 ? 0.55 : 0.92), 0.9, 0.0, vec3(0.0), SIDES[side]);
      if (kind == ${Bay.Shop}) back.colour = look.trim * 0.7;
      if (kind == ${Bay.Terrace} && side == 4) back.colour = srgb(vec3(150, 92, 66));
    } else if (kind == ${Bay.Terrace}) {
      back = Skin(look.wall * 0.92, 0.92, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
      vec2 pane = vec2(min(size.x - 0.7, 2.0), min(2.12, size.y - 0.15));
      vec2 shift = vec2((other - 0.5) * (size.x - pane.x - 0.3), low.y);
      vec2 a = shift - vec2(pane.x * 0.5, 0.0), b = shift + vec2(pane.x * 0.5, pane.y);
      blend(back, panes(at.xy, a, b, ray, frame, drop, slats, chance, other, w), box(at.xy, (a + b) * 0.5, pane, w));
    } else if (kind == ${Bay.Door} || leaves) back = door(at.xy, low, high, ray, look, block && !leaves, dx, dy, w);
    else if (kind == ${Bay.Garage}) back = garage(at.xy, low, high, look.door, other, dx, dy, w);
    else if (kind == ${Bay.Shop}) back = shop(at.xy, low, high, ray, chance, other, look.metal, w);
    else back = panes(at.xy, low, high, ray, frame, drop, slats, chance, other, w);
    back.colour *= dim * lit;
    // What is hung at the edge of the hole, seen before what is inside.
    if (kind == ${Bay.Terrace}) {
      float solid = (look.traits & ${Trait.Solid}) != 0 ? inside(q.y - low.y - 1.02, w.y) : 0.0;
      Skin parapet = skin;
      parapet.colour *= 1.0 - 0.2 * inside(abs(q.y - low.y - 1.02) - 0.03, w.y);
      blend(back, parapet, solid);
      if (solid < 0.5) blend(back, Skin(look.metal, 0.45, 0.4, vec3(0.0), vec3(0.0, 0.0, 1.0)), bars(q, low, vec2(high.x, low.y + 1.02), 0.11, w));
      if ((look.traits & ${Trait.Awnings}) != 0 && chance < 0.5) {
        vec3 cloth = other < 0.4 ? srgb(vec3(66, 100, 74)) : other < 0.75 ? srgb(vec3(204, 164, 108)) : srgb(vec3(158, 74, 60));
        cloth = mix(cloth, srgb(vec3(232, 224, 206)), lines(q.x, 0.42, 0.18, w.x) * step(0.5, fract(other * 9.0)));
        blend(back, Skin(cloth, 0.95, 0.0, vec3(0.0), normalize(vec3(0.0, 0.5, 1.0))), inside(high.y - 0.75 - chance - q.y, w.y));
      }
    }
    blend(skin, back, open_);
  }
  // Ironwork that far away is only painted; near the player it is real (engine/fronts).
  float painted = smoothstep(uDetail - 8.0, uDetail, away);
  Skin iron = Skin(look.metal, 0.5, 0.3, vec3(0.0), vec3(0.0, 0.0, 1.0));
  if (painted > 0.0 && barred) blend(skin, iron, bars(q, low - 0.06, high + 0.06, 0.13, w) * painted);
  if (hang >= 0) {
    vec2 from = pair(piece(hang, 0)), wide_ = pair(piece(hang, 1));
    vec4 b = piece(hang, 2), c = piece(hang, 3);
    int what = int(b.r);
    vec2 a = from, z = from + wide_, half_ = (a + z) * 0.5;
    // Under the slab of a balcony, and behind an awning, there is always shade.
    skin.colour *= 1.0 - 0.4 * smoothstep(b.g * 0.02 + 0.1, 0.0, a.y - p.y) * step(p.y, a.y) * box(p, half_, vec2(wide_.x, 9.0), w + 0.2);
    if (painted > 0.0) {
      Skin over = iron;
      float shown = box(p, half_, wide_, w);
      if (what == ${Hang.Iron}) shown = bars(p, a, z, 0.12, w);
      else if (what == ${Hang.Solid}) over = Skin(srgb(vec3(b.ba, c.r)) * (1.0 - 0.2 * inside(abs(p.y - z.y) - 0.05, w.y)), 0.9, 0.0, vec3(0.0), vec3(0.0, 0.0, 1.0));
      else if (what == ${Hang.Glazed}) over = panes(p, a, z, ray, vec3(0.6), 0.0, slats, chance, other, w);
      else over = Skin(srgb(vec3(b.ba, c.r)), 0.95, 0.0, vec3(0.0), normalize(vec3(0.0, 0.5, 1.0)));
      blend(skin, over, shown * painted);
      if (what != ${Hang.Awning}) skin.colour *= 1.0 - 0.45 * box(p, vec2(half_.x, a.y - 0.06), vec2(wide_.x, 0.14), w) * painted;
    }
  }
  if (kind == ${Bay.Balcony} && street) {
    if (painted > 0.0) {
      vec2 a = vec2(low.x - 0.3, low.y), b = vec2(high.x + 0.3, low.y + 1.0);
      blend(skin, iron, bars(q, a, b, 0.12, w) * painted);
      skin.colour *= 1.0 - 0.45 * box(q, vec2(0.0, low.y - 0.07), vec2(size.x + 0.7, 0.14), w) * painted;
    }
    skin.colour *= 1.0 - 0.3 * box(q, vec2(0.0, low.y - 0.3), vec2(size.x + 0.6, 0.35), w + 0.2);
  }
  if (style == ${Style.Arcaded} && opening == ${GRID_DECIDES} && up == 0 && kind != ${Bay.Door}) {
    // The porticoes: a deep hall behind each arch.
    vec2 a = vec2(-cell * 0.5 + 0.45, 0.0), b = vec2(cell * 0.5 - 0.45, min(storey * 1.0 - 0.3, 4.2));
    float way = arch(q, (a + b) * 0.5, b - a, w);
    skin.colour = mix(skin.colour, look.trim, max(arch(q, (a + b) * 0.5 + vec2(0.0, 0.09), b - a + 0.36, w) - way, 0.0));
    vec2 far_ = q + ray.xy / max(-ray.z, 0.05) * 3.2;
    vec3 hall = look.trim * 0.12 * (0.6 + 0.5 * noise2(far_ * 0.7)) * (0.5 + 0.5 * smoothstep(4.0, 0.0, far_.y));
    blend(skin, Skin(hall, 0.9, 0.0, vec3(1.0, 0.68, 0.34) * uNight * 0.12, vec3(0.0, 0.0, 1.0)), way);
  }
  return skin;
}
`;
