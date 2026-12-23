/**
 * How the scene becomes a picture: the shade that gathers in corners, under eaves and beneath cars (ambient occlusion
 * from the depth of each pixel), the glow around what shines, and the development of the colours, as in a photograph.
 */
import {
  AdditiveBlending,
  ClampToEdgeWrapping,
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGBFormat,
  RGFormat,
  Scene,
  ShaderMaterial,
  UnsignedInt101111Type,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from "three";

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Turns a depth into metres from the camera; `uLens` keeps what is needed from the projection. */
const METRES = /* glsl */ `
uniform vec4 uLens; // Two terms of the projection for depth, 1 if the depth is reversed.
float metres(float depth) {
  float z = uLens.z > 0.5 ? depth : depth * 2.0 - 1.0;
  return min(uLens.y / max(z + uLens.x, 1e-7), 60000.0);
}`;

const SHADE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform highp sampler2D uDepth;
uniform vec2 uSize, uSpread;
${METRES}
vec3 placeAt(vec2 uv) {
  float far = metres(texture2D(uDepth, uv).r);
  return vec3((uv * 2.0 - 1.0) * uSpread * far, -far);
}
void main() {
  vec3 here = placeAt(vUv);
  float far = -here.z;
  float seen = 1.0 - smoothstep(110.0, 260.0, far);
  if (seen <= 0.0) { gl_FragColor = vec4(1.0, far, 0.0, 1.0); return; }
  // The slope of the surface, from the neighbours that are on it.
  vec2 px = 1.0 / uSize;
  vec3 r = placeAt(vUv + vec2(px.x, 0.0)) - here, l = here - placeAt(vUv - vec2(px.x, 0.0));
  vec3 t = placeAt(vUv + vec2(0.0, px.y)) - here, b = here - placeAt(vUv - vec2(0.0, px.y));
  vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float jitter = fract(turn * 7.13);
  // From a hand to the width of an alley.
  float reach = 2.6;
  float onScreen = min(reach / (uSpread.y * far * 2.0), 0.3);
  float closed = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float share = (float(i) + 0.4 + 0.6 * jitter) / float(TAPS);
    float angle = turn + float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(angle) * uSpread.y / uSpread.x, sin(angle)) * onScreen * share * share;
    vec3 v = placeAt(clamp(at, 0.001, 0.999)) - here;
    float d2 = dot(v, v);
    float up = dot(v, normal) / sqrt(d2 + 1e-4) - 0.12 - 0.0008 * far;
    closed += max(up, 0.0) / (1.0 + d2 / (reach * reach) * 2.2);
  }
  float open = clamp(1.0 - closed * 2.1 / float(TAPS), 0.0, 1.0);
  gl_FragColor = vec4(mix(1.0, open, seen), far, 0.0, 1.0);
}`;

const SMOOTH = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform highp sampler2D uSource;
uniform vec2 uStep;
void main() {
  vec2 here = texture2D(uSource, vUv).rg;
  float sum = here.r, weights = 1.0;
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    vec2 there = texture2D(uSource, vUv + uStep * float(i)).rg;
    float weight = exp(-float(i * i) * 0.09) * max(0.0, 1.0 - abs(there.g - here.g) / (0.05 + here.g * 0.025));
    sum += there.r * weight;
    weights += weight;
  }
  gl_FragColor = vec4(sum / weights, here.g, 0.0, 1.0);
}`;

const SHRINK = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform float uFloor;
void main() {
  vec3 sum = vec3(0.0);
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    vec3 c = texture2D(uSource, vUv + (vec2(x, y) - 0.5) * uStep * 2.0).rgb;
    float light = max(c.r, max(c.g, c.b));
    c *= max(light - uFloor, 0.0) / max(light, 1e-4);
    // One point as bright as the sun must not blink over the whole picture.
    sum += min(c, vec3(24.0)) / (1.0 + (uFloor > 0.0 ? light * 0.12 : 0.0));
  }
  gl_FragColor = vec4(sum * 0.25, 1.0);
}`;

const GROW = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uStep;
void main() {
  vec3 sum = texture2D(uSource, vUv).rgb * 0.25;
  for (int i = 0; i < 4; i++) {
    vec2 side = i < 2 ? vec2(float(i * 2 - 1), 0.0) : vec2(0.0, float(i * 2 - 5));
    sum += texture2D(uSource, vUv + side * uStep).rgb * 0.125;
    sum += texture2D(uSource, vUv + (side + side.yx * vec2(1.0, -1.0)) * uStep).rgb * 0.0625;
  }
  gl_FragColor = vec4(sum, 1.0);
}`;

const DEVELOP = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uScene, uGlow;
uniform highp sampler2D uShade;
uniform highp sampler2D uDepth;
uniform vec2 uSize;
uniform float uGlowing, uNightly;
${METRES}
void main() {
  vec3 colour = texture2D(uScene, vUv).rgb;
  // The shade was worked out at half the size: only the points at the same distance count.
  float far = metres(texture2D(uDepth, vUv).r);
  vec2 cell = vUv * uSize - 0.5, corner = floor(cell), at = cell - corner;
  float shade = 0.0, weights = 1e-4;
  for (int i = 0; i < 4; i++) {
    vec2 k = vec2(i & 1, i >> 1);
    vec2 one = texture2D(uShade, (corner + k + 0.5) / uSize).rg;
    float weight = (k.x > 0.5 ? at.x : 1.0 - at.x) * (k.y > 0.5 ? at.y : 1.0 - at.y);
    weight *= 1e-3 + max(0.0, 1.0 - abs(one.g - far) / (0.08 + far * 0.03));
    shade += one.r * weight;
    weights += weight;
  }
  shade /= weights;
  float light = dot(colour, vec3(0.2126, 0.7152, 0.0722));
  // What the sun hits is hardly darkened, and the shade between warm walls is warm.
  shade = mix(shade, 1.0, smoothstep(0.55, 2.4, light) * 0.6);
  colour *= mix(vec3(1.0), pow(vec3(shade), vec3(0.94, 1.0, 1.08)), 0.92);
  colour += texture2D(uGlow, vUv).rgb * uGlowing;
  // A lens lets a little less light into the corners.
  vec2 off = vUv - 0.5;
  colour *= 1.0 - dot(off, off) * 0.26;
  // Shadows a little cooler, lights a little warmer, and some more colour.
  float tone = smoothstep(0.02, 1.4, light);
  colour *= mix(vec3(0.985, 1.0, 1.035), vec3(1.018, 1.0, 0.975), tone);
  colour = max(mix(vec3(dot(colour, vec3(0.2126, 0.7152, 0.0722))), colour, 1.03 - 0.03 * uNightly), 0.0);
  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`;

/** The glow is spread over this many sizes, each half the one before. */
const SIZES = 5;

const target = (format: "colour" | "shade", filter: typeof LinearFilter | typeof NearestFilter) =>
  new WebGLRenderTarget(1, 1, {
    format: format === "colour" ? RGBFormat : RGFormat,
    type: format === "colour" ? UnsignedInt101111Type : HalfFloatType,
    minFilter: filter,
    magFilter: filter,
    wrapS: ClampToEdgeWrapping,
    wrapT: ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
  });

export class Picture {
  private readonly shot: WebGLRenderTarget;
  private readonly shades = [target("shade", NearestFilter), target("shade", NearestFilter)];
  private readonly glows = Array.from({ length: SIZES }, () => target("colour", LinearFilter));
  private readonly sheet = new Mesh(new PlaneGeometry(2, 2));
  private readonly room = new Scene();
  private readonly eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly lens = { value: new Vector4() };
  private readonly spread = { value: new Vector2(1, 1) };
  private readonly half = { value: new Vector2(1, 1) };
  private readonly depth: IUniform<Texture | null> = { value: null };
  private readonly shade: ShaderMaterial;
  private readonly smooth: ShaderMaterial;
  private readonly shrink: ShaderMaterial;
  private readonly grow: ShaderMaterial;
  private readonly develop: ShaderMaterial;

  constructor(
    private readonly renderer: WebGLRenderer,
    samples: number,
    taps: number,
    night: IUniform<number>,
  ) {
    this.shot = target("colour", LinearFilter);
    this.shot.samples = samples;
    this.shot.depthBuffer = true;
    this.shot.depthTexture = new DepthTexture(1, 1, FloatType);
    this.depth.value = this.shot.depthTexture;
    const make = (fragmentShader: string, uniforms: Record<string, IUniform>, defines = {}): ShaderMaterial =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms,
        defines,
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
      });
    const { lens: uLens, spread: uSpread, half: uSize, depth: uDepth } = this;
    this.shade = make(SHADE, { uDepth, uSize, uSpread, uLens }, { TAPS: taps });
    this.smooth = make(SMOOTH, { uSource: { value: null }, uStep: { value: new Vector2() } });
    this.shrink = make(SHRINK, {
      uSource: { value: null },
      uStep: { value: new Vector2() },
      uFloor: { value: 0 },
    });
    this.grow = make(GROW, { uSource: { value: null }, uStep: { value: new Vector2() } });
    // Each size is added to the one twice as big.
    this.grow.blending = AdditiveBlending;
    this.develop = make(DEVELOP, {
      uScene: { value: this.shot.texture },
      uGlow: { value: this.glows[0].texture },
      uShade: { value: this.shades[0].texture },
      uGlowing: { value: 0 },
      uNightly: night,
      uDepth,
      uSize,
      uLens,
    });
    this.sheet.frustumCulled = false;
    this.room.add(this.sheet);
  }

  resize(width: number, height: number): void {
    this.shot.setSize(width, height);
    const [w, h] = [Math.max(width >> 1, 1), Math.max(height >> 1, 1)];
    this.half.value.set(w, h);
    for (const one of this.shades) one.setSize(w, h);
    this.glows.forEach((one, i) => one.setSize(Math.max(w >> i, 1), Math.max(h >> i, 1)));
  }

  private pass(material: ShaderMaterial, into: WebGLRenderTarget | null): void {
    this.sheet.material = material;
    this.renderer.setRenderTarget(into);
    this.renderer.render(this.room, this.eye);
  }

  private feed(material: ShaderMaterial, source: WebGLRenderTarget, x: number, y: number): ShaderMaterial {
    material.uniforms.uSource.value = source.texture;
    (material.uniforms.uStep.value as Vector2).set(x / source.width, y / source.height);
    return material;
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const { renderer, shades, glows } = this;
    renderer.setRenderTarget(this.shot);
    renderer.render(scene, camera);
    const lens: Matrix4 = camera.projectionMatrix;
    this.lens.value.set(lens.elements[10], lens.elements[14], camera.reversedDepth ? 1 : 0, 0);
    this.spread.value.set(1 / lens.elements[0], 1 / lens.elements[5]);
    const shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    this.pass(this.shade, shades[0]);
    this.pass(this.feed(this.smooth, shades[0], 1, 0), shades[1]);
    this.pass(this.feed(this.smooth, shades[1], 0, 1), shades[0]);
    glows.forEach((glow, i) => {
      this.shrink.uniforms.uFloor.value = i ? 0 : 1.15;
      this.pass(this.feed(this.shrink, i ? glows[i - 1] : this.shot, 0.5, 0.5), glow);
    });
    renderer.autoClear = false;
    for (let i = SIZES - 1; i > 0; i--) this.pass(this.feed(this.grow, glows[i], 1, 1), glows[i - 1]);
    renderer.autoClear = true;
    this.develop.uniforms.uGlowing.value = 0.045 + 0.05 * (this.develop.uniforms.uNightly.value as number);
    this.pass(this.develop, null);
    renderer.shadowMap.enabled = shadows;
  }

  dispose(): void {
    this.shot.depthTexture?.dispose();
    for (const one of [this.shot, ...this.shades, ...this.glows]) one.dispose();
    for (const one of [this.shade, this.smooth, this.shrink, this.grow, this.develop]) one.dispose();
    this.sheet.geometry.dispose();
  }
}
