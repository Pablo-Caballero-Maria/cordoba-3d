/**
 * The buildings' material. A wall only knows its length, its height, how many floors it has, a style and
 * a seed; the shader draws the rest: whitewash with coloured plinths and grilles, brick blocks with
 * awnings, shops, stone, the porticoes of the Corredera, and lit windows at night.
 */
import { DoubleSide, MeshStandardMaterial, Vector4, type IUniform, type Texture } from "three";

import { UNIT } from "@/lib/world/constants";
import { Cover, Style } from "@/lib/world/styles";
import { DOORS, LAMPLIGHT, NOISE, patchShader, type SharedUniforms } from "./shared";

const VERTEX_HEAD = /* glsl */ `
attribute vec4 facade;
attribute vec4 look;
attribute vec4 tint;
varying vec2 vFacade;
flat varying vec2 vSize;
flat varying vec4 vLook;
flat varying vec4 vTint;
varying vec3 vPlace;
varying vec3 vFace;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uNight, uWet, uPhoto, uTime;
uniform sampler2D uTileMap;
uniform vec4 uTileBox;
varying vec2 vFacade;
flat varying vec2 vSize;
flat varying vec4 vLook;
flat varying vec4 vTint;
varying vec3 vPlace;
varying vec3 vFace;
${NOISE}
${LAMPLIGHT}
uniform vec4 uDoors[${DOORS}], uDoorSizes[${DOORS}];
vec3 srgb(vec3 c) { return pow(c / 255.0, vec3(2.2)); }

// How much a pixel is inside a shape, from its signed distance and the size of the pixel.
float inside(float d, float w) { return clamp(0.5 - d / max(w, 1e-4), 0.0, 1.0); }
float box(vec2 p, vec2 centre, vec2 size, vec2 w) {
  vec2 d = abs(p - centre) - size * 0.5;
  return inside(d.x, w.x) * inside(d.y, w.y);
}
// An opening with a round arch on top; the size is the whole height.
float arch(vec2 p, float centre, float bottom, vec2 size, vec2 w) {
  float r = size.x * 0.5;
  float spring = bottom + size.y - r;
  float straight = box(p, vec2(centre, (bottom + spring) * 0.5), vec2(size.x, spring - bottom), w);
  float round_ = inside(length(p - vec2(centre, spring)) - r, max(w.x, w.y)) * step(spring, p.y);
  return max(straight, round_);
}
float lines(float x, float gap, float thick, float w) {
  float d = abs(fract(x / gap + 0.5) - 0.5) * gap - thick * 0.5;
  return mix(inside(d, w), thick / gap, smoothstep(gap * 0.35, gap * 0.9, w));
}

struct Skin { vec3 colour; float rough; vec3 glow; float metal; };

vec3 whitewash(float s) {
  if (s < 0.5) return srgb(vec3(246, 242, 233));
  if (s < 0.68) return srgb(vec3(243, 233, 212));
  if (s < 0.8) return srgb(vec3(238, 214, 163));
  if (s < 0.9) return srgb(vec3(230, 196, 150));
  return srgb(vec3(226, 216, 204));
}
vec3 accent(float s) {
  if (s < 0.4) return srgb(vec3(217, 160, 62));
  if (s < 0.55) return srgb(vec3(70, 108, 152));
  if (s < 0.75) return srgb(vec3(150, 146, 138));
  if (s < 0.9) return srgb(vec3(163, 88, 60));
  return srgb(vec3(92, 114, 82));
}
vec3 plaster(float s) {
  if (s < 0.25) return srgb(vec3(233, 218, 184));
  if (s < 0.45) return srgb(vec3(222, 196, 152));
  if (s < 0.62) return srgb(vec3(228, 204, 184));
  if (s < 0.85) return srgb(vec3(236, 230, 218));
  return srgb(vec3(205, 160, 126));
}
vec3 brick(float s) {
  if (s < 0.3) return srgb(vec3(172, 104, 78));
  if (s < 0.5) return srgb(vec3(190, 130, 98));
  if (s < 0.72) return srgb(vec3(206, 164, 118));
  if (s < 0.86) return srgb(vec3(150, 84, 66));
  return srgb(vec3(222, 204, 178));
}
vec3 modern(float s) {
  if (s < 0.4) return srgb(vec3(238, 233, 223));
  if (s < 0.6) return srgb(vec3(214, 205, 190));
  if (s < 0.75) return srgb(vec3(186, 128, 98));
  if (s < 0.9) return srgb(vec3(226, 208, 176));
  return srgb(vec3(172, 166, 158));
}
vec3 sheet(float s) {
  if (s < 0.4) return srgb(vec3(206, 204, 198));
  if (s < 0.6) return srgb(vec3(222, 212, 192));
  if (s < 0.75) return srgb(vec3(150, 168, 180));
  if (s < 0.88) return srgb(vec3(186, 132, 106));
  return srgb(vec3(128, 146, 128));
}

vec3 bricks(vec3 base, vec2 p, vec2 w, vec2 size, float strength) {
  float row = floor(p.y / size.y);
  float mortar = max(lines(p.y, size.y, size.y * 0.16, w.y), lines(p.x + mod(row, 2.0) * size.x * 0.5, size.x, size.y * 0.16, w.x));
  float each = hash2(vec2(floor((p.x + mod(row, 2.0) * size.x * 0.5) / size.x), row));
  float near_ = 1.0 - smoothstep(size.y * 0.3, size.y * 1.2, max(w.x, w.y));
  vec3 colour = base * (1.0 + (each - 0.5) * 0.3 * near_);
  return mix(colour, base * 1.28, mortar * strength * mix(0.4, 1.0, near_));
}

// A window: dark glass that reflects the sky, darker under the lintel, and lit or not at night.
void window_(inout Skin skin, float mask, vec2 p, float top, float id, vec3 frame, vec2 centre, vec2 size, vec2 w) {
  float glass = box(p, centre, size - 0.14, w);
  float cross_ = box(p, centre, vec2(0.05, size.y), w);
  vec3 pane = srgb(vec3(44, 56, 64)) * (0.75 + 0.6 * hash1(id));
  pane *= 1.0 - 0.6 * smoothstep(top - 0.45, top, p.y);
  float on = step(0.62, hash1(id * 1.7 + 3.0));
  vec3 lamp = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.86, 0.66), hash1(id + 9.0));
  float seen = mask * glass * (1.0 - cross_);
  skin.colour = mix(skin.colour, frame, mask);
  skin.colour = mix(skin.colour, pane, seen);
  skin.rough = mix(skin.rough, 0.12, seen);
  skin.metal = mix(skin.metal, 0.35, seen);
  skin.glow += lamp * seen * on * uNight * (0.35 + 0.5 * hash1(id + 2.0));
}

void railing(inout Skin skin, vec2 p, float centre, float width, float floor_, vec2 w, vec3 iron) {
  float zone = box(p, vec2(centre, floor_ + 0.5), vec2(width, 1.0), w);
  float bars = max(lines(p.x, 0.13, 0.025, w.x), max(box(p, vec2(centre, floor_ + 1.0), vec2(width, 0.06), w), box(p, vec2(centre, floor_ + 0.06), vec2(width + 0.1, 0.14), w)));
  skin.colour = mix(skin.colour, iron, zone * bars);
}

// A shop on the ground floor: glass, a sign and sometimes a shutter.
void shop(inout Skin skin, vec2 p, float x, float cell, float id, float fh, vec2 w) {
  float wide = cell - 0.7;
  float hall = min(fh - 0.75, 2.7);
  float open_ = box(p, vec2(x, hall * 0.5 + 0.1), vec2(wide, hall), w);
  float shut = step(0.72, hash1(id + 5.0));
  vec3 glass = srgb(vec3(52, 58, 62)) * (0.8 + hash2(floor(p * 1.3) + id) * 0.7);
  vec3 blind = srgb(vec3(150, 150, 148)) * (0.85 + 0.15 * lines(p.y, 0.12, 0.05, w.y));
  float sign_ = box(p, vec2(x, hall + 0.42), vec2(wide, 0.46), w);
  vec3 tone = 0.15 + 0.75 * vec3(hash1(id), hash1(id + 1.0), hash1(id + 2.0));
  skin.colour = mix(skin.colour, mix(glass, blind, shut), open_);
  skin.rough = mix(skin.rough, mix(0.15, 0.6, shut), open_);
  skin.colour = mix(skin.colour, tone * tone, sign_ * 0.9);
  skin.glow += (vec3(1.0, 0.86, 0.66) * open_ * (1.0 - shut) * 0.75 + tone * sign_ * 0.5) * uNight;
}

Skin wall(vec2 p, vec2 size_, float style, float seed, float floors) {
  float height_ = size_.x, wide = size_.y;
  vec2 w = max(fwidth(p), vec2(1e-3));
  float px = max(w.x, w.y);
  float s = hash1(seed), s2 = hash1(seed + 31.0), s3 = hash1(seed + 77.0);
  Skin skin = Skin(vec3(0.8), 0.92, vec3(0.0), 0.0);

  bool flat_ = vTint.w < 0.5 || vTint.w > 3.5;
  float body = flat_ && height_ > 4.1 ? height_ - 0.95 : height_;
  float fh = body / max(floors, 1.0);
  float f0 = clamp(floor(p.y / fh), 0.0, max(floors - 1.0, 0.0));
  float y = p.y - f0 * fh;
  bool street = f0 < 0.5;
  bool crown = p.y > body;
  float grime = fbm(p * vec2(0.6, 0.35) + seed);

  float bay = 3.2;
  if (style == ${Style.Whitewashed}.0) bay = 2.9;
  if (style == ${Style.Plaster}.0) bay = 2.5;
  if (style == ${Style.Stone}.0) bay = 6.0;
  if (style == ${Style.Arcaded}.0) bay = 4.0;
  if (style == ${Style.Industrial}.0) bay = 5.5;
  if (style == ${Style.Villa}.0) bay = 3.6;
  float bays = floor((wide - 0.3) / bay);
  if (bays < 1.0 && wide > 1.9) bays = 1.0;
  float cell = wide / max(bays, 1.0);
  float col = floor(p.x / cell);
  vec2 q = vec2((fract(p.x / cell) - 0.5) * cell, y);
  float id = seed * 7.0 + col * 13.0 + f0 * 57.0 + floor(wide * 3.0);
  bool open_ = bays > 0.5 && !crown && height_ > 2.4;

  if (style == ${Style.Whitewashed}.0 || style == ${Style.Villa}.0) {
    vec3 base = whitewash(style == ${Style.Villa}.0 ? s * 0.85 : s);
    vec3 trim = accent(s2);
    skin.colour = base * (0.93 + 0.1 * grime);
    float plinth = s3 < 0.62 ? 0.95 : 0.0;
    skin.colour = mix(skin.colour, trim, inside(p.y - plinth, w.y) * step(0.1, plinth));
    skin.colour = mix(skin.colour, mix(base, trim, step(s3, 0.3)) * 0.92, inside(abs(p.y - body + 0.14) - 0.12, w.y));
    if (open_) {
      float door = floor(s2 * bays);
      vec3 iron = srgb(vec3(38, 36, 34));
      if (street && col == door && wide > 3.4) {
        float frame = box(q, vec2(0, 1.3), vec2(1.62, 2.6), w);
        float leaf = box(q, vec2(0, 1.2), vec2(1.3, 2.4), w);
        vec3 wood = mix(srgb(vec3(92, 58, 34)), srgb(vec3(48, 72, 58)), step(0.8, s3));
        skin.colour = mix(skin.colour, trim, frame);
        skin.colour = mix(skin.colour, wood * (0.8 + 0.25 * lines(q.x, 0.33, 0.04, w.x)), leaf);
      } else {
        vec2 size = style == ${Style.Villa}.0 ? vec2(1.4, 1.25) : street ? vec2(1.0, 1.5) : vec2(1.0, 1.7);
        float sill = street ? 1.05 : style == ${Style.Villa}.0 ? 1.0 : 0.35;
        vec2 c = vec2(0, sill + size.y * 0.5);
        float framed = step(s3, 0.45);
        skin.colour = mix(skin.colour, mix(base * 0.97, trim, framed), box(q, c, size + 0.32, w));
        window_(skin, box(q, c, size, w), q, sill + size.y, id, srgb(vec3(96, 66, 42)), c, size, w);
        if (street) {
          float bars = max(lines(q.x, 0.14, 0.022, w.x), lines(q.y - sill, 0.42, 0.03, w.y));
          skin.colour = mix(skin.colour, iron, bars * box(q, c, size + 0.08, w) * step(s2, 0.85));
        } else if (style != ${Style.Villa}.0) {
          railing(skin, q, 0.0, 1.5, 0.3, w, iron);
          // Geraniums on some balconies.
          float pots = box(q, vec2(0, 0.62), vec2(1.3, 0.34), w) * step(0.68, hash1(id + 4.0));
          float leaf = noise2(p * 14.0);
          vec3 bloom = mix(srgb(vec3(74, 104, 52)), srgb(vec3(206, 48, 62)), step(0.58, leaf));
          skin.colour = mix(skin.colour, bloom, pots * step(0.3, leaf) * (1.0 - smoothstep(0.05, 0.3, px)));
        }
      }
    }
  } else if (style == ${Style.Plaster}.0) {
    vec3 base = plaster(s);
    skin.colour = base * (0.92 + 0.1 * grime);
    skin.colour = mix(skin.colour, base * 1.12, inside(abs(y - 0.02) - 0.14, w.y) * step(0.5, f0));
    skin.colour = mix(skin.colour, base * 1.15, inside(abs(p.y - body + 0.2) - 0.22, w.y));
    if (open_) {
      if (street && floors > 1.5 && wide > 4.0) {
        shop(skin, q, 0.0, cell, id, fh, w);
      } else {
        vec2 size = vec2(1.1, min(fh - 0.75, 2.3));
        vec2 c = vec2(0, 0.25 + size.y * 0.5);
        skin.colour = mix(skin.colour, base * 1.18, box(q, c + vec2(0, 0.1), size + vec2(0.42, 0.34), w));
        window_(skin, box(q, c, size, w), q, 0.25 + size.y, id, srgb(vec3(226, 220, 208)), c, size, w);
        railing(skin, q, 0.0, 1.55, 0.2, w, srgb(vec3(34, 34, 34)));
      }
    }
  } else if (style == ${Style.Brick}.0 || style == ${Style.Modern}.0) {
    bool isBrick = style == ${Style.Brick}.0;
    vec3 base = isBrick ? brick(s) : modern(s);
    vec3 trim = isBrick ? srgb(vec3(224, 214, 196)) : base * 0.86;
    skin.colour = isBrick ? bricks(base, p, w, vec2(0.26, 0.075), 0.55) : base;
    skin.colour *= 0.93 + 0.1 * grime;
    skin.colour = mix(skin.colour, trim, inside(abs(y - 0.02) - 0.13, w.y) * step(0.5, f0) * step(s3, 0.7));
    if (open_) {
      if (street && floors > 3.5 && wide > 4.0 && s2 < 0.75) {
        shop(skin, q, 0.0, cell, id, fh, w);
      } else {
        bool terrace = !street && mod(col + floor(s2 * 3.0), s3 < 0.5 ? 2.0 : 3.0) < 0.5 && wide > 6.0;
        if (terrace) {
          vec2 size = vec2(cell - 0.5, fh - 0.42);
          float hole = box(q, vec2(0, 0.12 + size.y * 0.5), size, w);
          skin.colour = mix(skin.colour, base * 0.34 * (0.7 + 0.5 * smoothstep(fh, 0.0, y)), hole);
          vec2 door = vec2(min(1.9, cell - 1.0), 2.05);
          window_(skin, box(q, vec2(0, 1.15), door, w), q, 2.2, id, srgb(vec3(196, 194, 188)), vec2(0, 1.15), door, w);
          float solid = box(q, vec2(0, 0.55), vec2(size.x + 0.1, 1.05), w);
          if (s2 < 0.5) skin.colour = mix(skin.colour, isBrick ? skin.colour * 0.2 + base * 0.95 : trim, solid);
          else railing(skin, q, 0.0, size.x, 0.05, w, srgb(vec3(206, 204, 198)));
          // Córdoba's summers: awnings over the terraces.
          float toldo = box(q, vec2(0, fh - 0.75), vec2(size.x, 1.0), w) * step(0.55, hash1(id + 11.0));
          vec3 cloth = s3 < 0.4 ? srgb(vec3(62, 100, 70)) : s3 < 0.7 ? srgb(vec3(206, 156, 92)) : srgb(vec3(166, 70, 56));
          cloth = mix(cloth, srgb(vec3(236, 228, 210)), lines(q.x, 0.5, 0.22, w.x) * step(0.5, s2));
          skin.colour = mix(skin.colour, cloth, toldo);
          skin.glow *= 1.0 - toldo;
        } else {
          vec2 size = vec2(isBrick ? 1.45 : 1.75, 1.35);
          vec2 c = vec2(0, 0.95 + size.y * 0.5);
          window_(skin, box(q, c, size, w), q, 0.95 + size.y, id, srgb(vec3(222, 220, 214)), c, size, w);
          // Roller blinds, each at its own height.
          float down = size.y * pow(hash1(id + 21.0), 1.6);
          float blind = box(q, vec2(0, 0.95 + size.y - down * 0.5), vec2(size.x, down), w);
          vec3 slat = srgb(vec3(214, 206, 190)) * (0.9 + 0.12 * lines(q.y, 0.06, 0.02, w.y));
          skin.colour = mix(skin.colour, slat, blind);
          skin.glow *= 1.0 - blind;
          skin.rough = mix(skin.rough, 0.8, blind);
          skin.metal *= 1.0 - blind;
        }
      }
    }
  } else if (style == ${Style.Industrial}.0) {
    vec3 base = sheet(s);
    skin.colour = base * (0.82 + 0.2 * lines(p.x, 0.32, 0.17, w.x)) * (0.86 + 0.18 * grime);
    skin.rough = 0.62;
    if (wide > 9.0 && open_) {
      float strip = box(q, vec2(0, height_ - 1.6), vec2(cell - 0.5, 0.95), w);
      window_(skin, strip, q, height_ - 1.1, id, srgb(vec3(150, 150, 150)), vec2(0, height_ - 1.6), vec2(cell - 0.5, 0.95), w);
      if (hash1(id + 3.0) > 0.68) {
        float door = box(q, vec2(0, 2.0), vec2(3.8, 4.0), w) * step(5.0, height_);
        skin.colour = mix(skin.colour, srgb(vec3(120, 128, 134)) * (0.85 + 0.2 * lines(p.y, 0.5, 0.06, w.y)), door);
      }
    }
  } else if (style == ${Style.Glass}.0) {
    vec2 g = vec2(1.5, fh * 0.5);
    float frame = max(lines(p.x, g.x, 0.08, w.x), lines(p.y, g.y, 0.1, w.y));
    float pane = hash2(floor(p / g) + seed);
    skin.colour = mix(srgb(vec3(58, 84, 98)) * (0.7 + 0.6 * pane), srgb(vec3(176, 178, 178)), frame);
    skin.rough = mix(0.08, 0.5, frame);
    skin.metal = mix(0.55, 0.3, frame);
    skin.glow += vec3(1.0, 0.9, 0.74) * step(0.55, pane) * (1.0 - frame) * uNight * 0.55;
  } else if (style == ${Style.Stone}.0 || style == ${Style.Ashlar}.0) {
    vec3 base = mix(srgb(vec3(206, 178, 132)), srgb(vec3(188, 156, 112)), s);
    skin.colour = bricks(base, p, w, vec2(0.95, 0.42), 0.3) * (0.74 + 0.4 * grime);
    if (style == ${Style.Stone}.0 && open_ && height_ > 5.0) {
      float tall = min(height_ * 0.32, 3.2);
      vec2 r = vec2(q.x, p.y);
      float bottom = height_ * 0.52;
      skin.colour = mix(skin.colour, base * 1.1, arch(r, 0.0, bottom - 0.15, vec2(1.5, tall + 0.4), w));
      float hole = arch(r, 0.0, bottom, vec2(1.0, tall), w);
      skin.colour = mix(skin.colour, srgb(vec3(46, 44, 46)), hole);
      skin.rough = mix(skin.rough, 0.2, hole);
      skin.glow += vec3(1.0, 0.7, 0.38) * hole * uNight * 0.3;
    }
  } else if (style == ${Style.Arcaded}.0) {
    vec3 base = srgb(vec3(214, 150, 104));
    vec3 cream = srgb(vec3(238, 214, 170));
    skin.colour = bricks(base, p, w, vec2(0.28, 0.08), 0.35) * (0.9 + 0.12 * grime);
    float hall = min(fh * 1.25, 4.4);
    if (p.y < hall) {
      float r = cell * 0.5 - 0.42;
      skin.colour = mix(skin.colour, cream, arch(vec2(q.x, p.y), 0.0, -0.2, vec2(r * 2.0 + 0.34, hall - 0.1), w));
      float hole = arch(vec2(q.x, p.y), 0.0, -0.2, vec2(r * 2.0, hall - 0.25), w);
      skin.colour = mix(skin.colour, srgb(vec3(72, 52, 40)) * (0.5 + 0.4 * noise2(p)), hole);
      skin.glow += vec3(1.0, 0.68, 0.34) * hole * uNight * 0.35;
    } else if (open_) {
      float rest = (body - hall) / max(floors - 1.0, 1.0);
      float up = mod(p.y - hall, rest);
      vec2 r = vec2(q.x, up);
      vec2 size = vec2(1.15, min(rest - 0.6, 2.2));
      vec2 c = vec2(0, 0.15 + size.y * 0.5);
      skin.colour = mix(skin.colour, cream, box(r, c, size + 0.36, w));
      window_(skin, box(r, c, size, w), r, 0.15 + size.y, id + floor((p.y - hall) / rest) * 7.0, srgb(vec3(66, 92, 74)), c, size, w);
      vec2 rail = vec2(p.x, up);
      railing(skin, rail, wide * 0.5, wide, 0.02, w, srgb(vec3(52, 70, 58)));
    }
  } else if (style == ${Style.Hedge}.0) {
    float leaf = noise2((vPlace.xz + vPlace.y) * 9.0) * 0.6 + noise2(vPlace.xy * 21.0) * 0.4;
    skin.colour = mix(srgb(vec3(44, 66, 34)), srgb(vec3(104, 130, 62)), leaf);
  } else if (style == ${Style.Fence}.0) {
    float bars = max(lines(p.x, 0.14, 0.03, w.x), lines(p.y + 0.1, 0.75, 0.05, w.y));
    if (bars < 0.35 && px < 0.12) discard;
    if (px >= 0.12 && hash2(gl_FragCoord.xy) > 0.4) discard;
    skin.colour = srgb(vec3(72, 78, 74));
    skin.rough = 0.5;
  } else {
    skin.colour = srgb(vec3(226, 218, 204)) * (0.78 + 0.28 * grime);
  }
  if (crown) skin.colour *= 0.97;
  // Contact shadow at the foot of the wall and dirt that comes up from the street.
  skin.colour *= mix(0.66, 1.0, smoothstep(-0.2, 1.6, p.y)) * (0.96 + 0.04 * smoothstep(0.0, 6.0, p.y));
  return skin;
}

Skin roof(float cover) {
  vec3 taken = pow(vTint.rgb / 255.0, vec3(2.2)) * 1.5;
  Skin skin = Skin(taken, 0.95, vec3(0.0), 0.0);
  vec3 n = normalize(vFace);
  vec2 down = length(n.xz) > 0.02 ? normalize(n.xz) : vec2(0.0, 1.0);
  vec2 p = vec2(dot(vPlace.xz, vec2(-down.y, down.x)), dot(vPlace.xz, down) / max(n.y, 0.3));
  vec2 w = max(fwidth(p), vec2(1e-3));
  float grime = fbm(vPlace.xz * 0.35);
  if (cover == ${Cover.Tiles}.0) {
    vec3 clay = mix(srgb(vec3(178, 140, 100)), srgb(vec3(196, 126, 88)), hash2(floor(vPlace.xz * 0.04)));
    vec3 base = mix(clay, taken, 0.55);
    float near_ = 1.0 - smoothstep(0.08, 0.3, max(w.x, w.y));
    float tube = sin(p.x * 6.2832 / 0.24);
    float row = fract(p.y / 0.34);
    float each = hash2(vec2(floor(p.x / 0.24), floor(p.y / 0.34)));
    skin.colour = base * (0.84 + 0.3 * grime);
    skin.colour *= mix(1.0, (0.8 + 0.24 * tube) * (0.86 + 0.18 * row) * (0.84 + 0.32 * each), near_);
  } else if (cover == ${Cover.Metal}.0) {
    skin.colour = mix(taken, vec3(dot(taken, vec3(0.33))), 0.3) * (0.86 + 0.16 * lines(p.x, 0.45, 0.2, w.x)) * (0.85 + 0.25 * grime);
    skin.rough = 0.55;
    skin.metal = 0.25;
  } else if (cover == ${Cover.ClayTerrace}.0) {
    vec3 clay = mix(srgb(vec3(176, 98, 70)), taken, 0.5);
    skin.colour = clay * (0.86 + 0.24 * grime) * (1.0 - 0.14 * max(lines(p.x, 0.28, 0.02, w.x), lines(p.y, 0.28, 0.02, w.y)));
  } else {
    vec3 grey = mix(vec3(0.5, 0.47, 0.42), taken, 0.65);
    skin.colour = grey * (0.8 + 0.34 * grime) * (1.0 - 0.1 * max(lines(p.x, 0.5, 0.03, w.x), lines(p.y, 0.5, 0.03, w.y)));
  }
  return skin;
}
`;

/** The aerial picture a tile's roofs and ground show, and the rectangle it covers. */
export interface TilePicture {
  uTileMap: IUniform<Texture | null>;
  uTileBox: IUniform<Vector4>;
}

export function createFacadeMaterial(shared: SharedUniforms, picture?: TilePicture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ side: DoubleSide, roughness: 1, metalness: 0 });
  const own = picture ?? { uTileMap: { value: null }, uTileBox: { value: new Vector4(0, 0, 1, 0) } };
  material.onBeforeCompile = (shader) =>
    patchShader(
      shader,
      { ...shared, ...own },
      {
        vertexHead: VERTEX_HEAD,
        fragmentHead: FRAGMENT_HEAD,
        vertex: {
          begin_vertex: /* glsl */ `
          vec3 transformed = position;
          vFacade = facade.xy * ${UNIT.toFixed(3)};
          vSize = facade.zw * ${UNIT.toFixed(3)};
          vLook = look;
          vTint = tint;
          vFace = normalize(mat3(modelMatrix) * normal);
          vPlace = (modelMatrix * vec4(position, 1.0)).xyz;`,
        },
        fragment: {
          map_fragment: /* glsl */ `
          for (int i = 0; i < ${DOORS}; i++) {
            vec2 off = vPlace.xz - uDoors[i].xy;
            vec2 turned = abs(vec2(dot(off, uDoors[i].zw), dot(off, vec2(-uDoors[i].w, uDoors[i].z))));
            vec4 size = uDoorSizes[i];
            float arch = size.w + sqrt(max(size.x * size.x - turned.x * turned.x, 0.0));
            if (turned.x < size.x && turned.y < size.y && vPlace.y > size.z - 2.0 && vPlace.y < arch) discard;
          }
          Skin skin;
          if (vLook.w > 0.5) skin = roof(vTint.w);
          else skin = wall(vFacade, vSize, vLook.x, vLook.y, vLook.z);
          if (vLook.w > 0.5 && uPhoto > 0.5 && uTileBox.w > 0.5) {
            skin.colour = texture2D(uTileMap, (vPlace.xz - uTileBox.xy) / uTileBox.z).rgb;
          }
          diffuseColor.rgb = skin.colour;`,
          roughnessmap_fragment: /* glsl */ `
          float roughnessFactor = mix(skin.rough, skin.rough * 0.55, uWet);`,
          metalnessmap_fragment: /* glsl */ `
          float metalnessFactor = skin.metal;`,
          emissivemap_fragment: /* glsl */ `
          totalEmissiveRadiance += skin.glow + skin.colour * lampLight(vPlace, vLook.w > 0.5 ? 14.0 : vFacade.y, uNight) * 1.5;`,
        },
      },
    );
  material.customProgramCacheKey = () => "facade";
  return material;
}
