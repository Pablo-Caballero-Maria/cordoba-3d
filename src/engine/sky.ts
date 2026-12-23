/** The sky: sun, moon, stars and clouds, the light they give and the haze that hides the distance. */
import {
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

import { lerp, smoothstep } from "@/lib/world/geometry";
import { NOISE, type SharedUniforms } from "./materials/shared";

export interface Weather {
  /** Share of the sky covered, 0 to 1. */
  clouds: number;
  /** 0 dry to 1 pouring. */
  rain: number;
  /** 0 calm to 1 gale. */
  wind: number;
  fog: number;
}

export const CLEAR: Weather = { clouds: 0.12, rain: 0, wind: 0.25, fog: 0 };

const colour = (hex: string): Color => new Color(hex);
/** Colours by the height of the sun, in degrees. */
const HOURS: { at: number; zenith: Color; horizon: Color; sun: Color; light: number; ambient: number }[] = [
  {
    at: -18,
    zenith: colour("#0d1a3f"),
    horizon: colour("#39405f"),
    sun: colour("#7f93c4"),
    light: 0.75,
    ambient: 1.15,
  },
  {
    at: -8,
    zenith: colour("#12234c"),
    horizon: colour("#4a4866"),
    sun: colour("#8493c0"),
    light: 0.6,
    ambient: 1.05,
  },
  {
    at: -2,
    zenith: colour("#26437c"),
    horizon: colour("#d98a63"),
    sun: colour("#ff9a5a"),
    light: 0.5,
    ambient: 0.8,
  },
  {
    at: 4,
    zenith: colour("#3f6fae"),
    horizon: colour("#f0bd8c"),
    sun: colour("#ffb473"),
    light: 2.1,
    ambient: 0.7,
  },
  {
    at: 14,
    zenith: colour("#3a78c6"),
    horizon: colour("#cfdcE2"),
    sun: colour("#ffe0b4"),
    light: 3.5,
    ambient: 0.92,
  },
  {
    at: 35,
    zenith: colour("#2a6cc4"),
    horizon: colour("#bcd6ea"),
    sun: colour("#fff1d8"),
    light: 4.2,
    ambient: 1,
  },
  {
    at: 80,
    zenith: colour("#2263bd"),
    horizon: colour("#b5d3ec"),
    sun: colour("#fff6e6"),
    light: 4.4,
    ambient: 1,
  },
];

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vDirection;
uniform vec3 uZenith, uHorizon, uSunColour, uSun, uMoon;
uniform float uClouds, uNight, uTime, uWind, uDisc, uBake, uGloom;
${NOISE}
void main() {
  vec3 d = normalize(vDirection);
  float up = max(d.y, 0.0);
  vec3 sky = mix(uHorizon, uZenith, pow(1.0 - pow(1.0 - up, 3.0), 0.85));
  float toSun = max(dot(d, uSun), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.45, uSun.y);
  sky += uSunColour * (pow(toSun, 6.0) * 0.12 * (0.4 + low) + pow(toSun, 60.0) * 0.22) * (1.0 - uNight) * (1.0 - uClouds * 0.8);
  // Stars and the moon.
  if (uNight > 0.02 && d.y > 0.0) {
    vec3 cell = floor(d * 190.0);
    float star = step(0.9955, hash2(cell.xy + cell.z * 17.0));
    float shine = 1.0 - smoothstep(0.1, 0.5, length(fract(d * 190.0) - 0.5));
    sky += star * shine * uNight * smoothstep(0.02, 0.3, d.y) * (1.0 - uClouds) * 0.9;
    float moon = smoothstep(0.99985, 0.9999, dot(d, uMoon));
    sky = mix(sky, vec3(0.95, 0.93, 0.85) * (0.8 + 0.2 * noise2(d.xy * 160.0)), moon * uNight * (1.0 - uClouds * 0.8));
    sky += vec3(0.4, 0.45, 0.6) * pow(max(dot(d, uMoon), 0.0), 220.0) * 0.25 * uNight;
  }
  sky += uSunColour * smoothstep(0.99992, 0.99997, dot(d, uSun)) * 14.0 * uDisc * (1.0 - uClouds * 0.9);
  // Two layers of clouds on a plane high above.
  if (d.y > 0.015) {
    vec2 p = d.xz / (d.y + 0.12);
    float drift = uTime * (0.002 + 0.006 * uWind);
    float shape = fbm(p * 0.9 + drift) * 0.62 + fbm(p * 2.7 - drift * 1.6) * 0.38;
    float cover = smoothstep(1.02 - uClouds, 1.32 - uClouds, shape + 0.28 * uClouds + 0.1);
    float thick = smoothstep(0.35, 0.95, fbm(p * 1.4 + drift + 9.0));
    vec3 lit = mix(vec3(1.0), uSunColour, 0.45) * mix(0.95, 0.5, thick * (0.4 + uClouds * 0.6)) * mix(1.0, 0.055, uNight);
    lit = mix(lit, uHorizon * 1.1, 0.25 + 0.35 * low);
    sky = mix(sky, lit, cover * smoothstep(0.015, 0.16, d.y) * 0.92);
  }
  sky *= 1.0 - uGloom * smoothstep(0.0, 0.12, d.y);
  if (d.y < 0.0) sky = mix(uHorizon, uHorizon * 0.55, smoothstep(0.0, -0.4, d.y));
  // In a white city what fills the shade is not the blue of the sky but the light of the walls in front.
  if (uBake > 0.5) {
    float grey = dot(sky, vec3(0.3, 0.55, 0.15));
    sky = mix(sky, grey * vec3(1.08, 1.0, 0.9), d.y < 0.0 ? 0.95 : 0.72);
  }
  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly sun = new DirectionalLight(0xffffff, 3);
  readonly fog = new FogExp2(0xbcd6ea, 0.00008);
  /** Towards the sun, or the moon when it is what lights the city. */
  readonly direction = new Vector3(0.4, 0.8, 0.3);
  private readonly ambient = new HemisphereLight(0xffffff, 0x9a8a70, 0);
  private readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly studio = new Scene();
  private readonly pmrem: PMREMGenerator;
  private environment?: WebGLRenderTarget;
  private baked = { altitude: 99, clouds: 9, at: -99 };
  private lightning = 0;

  constructor(
    private readonly scene: Scene,
    renderer: WebGLRenderer,
    private readonly shared: SharedUniforms,
  ) {
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uZenith: { value: new Color() },
        uHorizon: { value: new Color() },
        uSunColour: { value: new Color() },
        uSun: { value: new Vector3(0, 1, 0) },
        uMoon: { value: new Vector3(-0.35, 0.62, 0.7).normalize() },
        uClouds: { value: 0 },
        uGloom: { value: 0 },
        uDisc: { value: 1 },
        uBake: { value: 0 },
        uNight: shared.uNight,
        uTime: shared.uTime,
        uWind: shared.uWind,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p;
        }`,
      fragmentShader: SKY_FRAGMENT,
    });
    this.dome = new Mesh(new SphereGeometry(10, 32, 20), material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome, this.sun, this.sun.target, this.ambient);
    scene.fog = this.fog;
    this.pmrem = new PMREMGenerator(renderer);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
  }

  /** `altitude` and `azimuth` of the sun in radians. */
  update(altitude: number, azimuth: number, weather: Weather, time: number): void {
    const degrees = (altitude * 180) / Math.PI;
    let i = 0;
    while (i < HOURS.length - 2 && degrees > HOURS[i + 1].at) i++;
    const [a, b] = [HOURS[i], HOURS[i + 1]];
    const share = Math.min(Math.max((degrees - a.at) / (b.at - a.at), 0), 1);
    const uniforms = this.dome.material.uniforms;
    const grey = Math.max((weather.clouds - 0.35) / 0.65, weather.fog * 0.9, 0);
    const gloom = grey * 0.2 + weather.rain * 0.35;
    const night = 1 - smoothstep(-7, 1.5, degrees);
    this.shared.uNight.value = 1 - smoothstep(-3, 3, degrees + 1 - grey * 2);
    this.shared.uWet.value = lerp(
      this.shared.uWet.value,
      weather.rain > 0.02 ? Math.min(0.5 + weather.rain, 1) : 0,
      0.02,
    );
    this.shared.uWind.value = 0.15 + weather.wind * 0.85;

    const zenith = (uniforms.uZenith.value as Color).lerpColors(a.zenith, b.zenith, share);
    const horizon = (uniforms.uHorizon.value as Color).lerpColors(a.horizon, b.horizon, share);
    const sunColour = (uniforms.uSunColour.value as Color).lerpColors(a.sun, b.sun, share);
    const dull = new Color(0.62, 0.66, 0.7).multiplyScalar(lerp(1, 0.05, night));
    zenith.lerp(dull, grey * 0.85);
    horizon.lerp(dull.multiplyScalar(1.12), grey * 0.8).multiplyScalar(1 - gloom);
    uniforms.uGloom.value = gloom;
    uniforms.uClouds.value = weather.clouds;
    uniforms.uDisc.value = degrees > -1.5 ? 1 : 0;

    const flat = Math.cos(altitude);
    const sun = uniforms.uSun.value as Vector3;
    sun.set(Math.sin(azimuth) * flat, Math.sin(altitude), -Math.cos(azimuth) * flat);
    // When the sun has set, the light comes from the moon.
    if (degrees > -4) this.direction.set(sun.x, Math.max(sun.y, 0.05), sun.z).normalize();
    else this.direction.copy(uniforms.uMoon.value as Vector3);
    this.sun.color.copy(sunColour);
    this.sun.intensity = lerp(a.light, b.light, share) * (1 - grey * 0.86);
    const ambient = lerp(a.ambient, b.ambient, share);
    this.scene.environmentIntensity = ambient * (1 - grey * 0.22) * 1.35;
    // What the ground bounces back into the shade, warm in these streets.
    this.ambient.color.copy(horizon).lerp(sunColour, 0.4);
    this.ambient.groundColor.set(0xd9b98c);
    this.ambient.intensity = ambient * 0.6 * (1 - gloom) + this.lightning;
    this.lightning *= 0.8;

    this.fog.color.copy(horizon).multiplyScalar(0.96);
    this.fog.density = 0.000055 + weather.fog * 0.0035 + weather.rain * 0.0005 + grey * 0.00006;
    this.shared.uSkyColour.value.copy(horizon);

    const moved =
      Math.abs(altitude - this.baked.altitude) > 0.012 ||
      Math.abs(gloom + weather.clouds - this.baked.clouds) > 0.05;
    if (moved && time - this.baked.at > 0.4) this.bake(altitude, gloom + weather.clouds, time);
  }

  /** The light of the sky on what is in the shade, and what glass and water reflect. */
  private bake(altitude: number, clouds: number, time: number): void {
    this.baked = { altitude, clouds, at: time };
    this.studio.add(this.dome);
    const disc = this.dome.material.uniforms.uDisc.value as number;
    this.dome.material.uniforms.uDisc.value = 0;
    this.dome.material.uniforms.uBake.value = 1;
    const next = this.pmrem.fromScene(this.studio, 0.02, 0.1, 100);
    this.dome.material.uniforms.uDisc.value = disc;
    this.dome.material.uniforms.uBake.value = 0;
    this.scene.add(this.dome);
    this.scene.environment = next.texture;
    this.environment?.dispose();
    this.environment = next;
  }

  flash(): void {
    this.lightning = 3;
  }

  /** Puts the shadows around a point; the wider they reach, the less sharp they are. */
  aimShadows(focus: Vector3, reach: number, camera: Camera): void {
    const shadow = this.sun.shadow.camera;
    if (Math.abs(shadow.right - reach) > reach * 0.02) {
      shadow.left = -reach;
      shadow.right = reach;
      shadow.top = reach;
      shadow.bottom = -reach;
      shadow.near = 1;
      shadow.far = 900 + reach * 4;
      shadow.updateProjectionMatrix();
      this.sun.shadow.normalBias = 0.03 + reach * 0.0006;
    }
    // Looking ahead of the camera wastes less of the map behind it.
    const ahead = camera.getWorldDirection(new Vector3());
    const centre = new Vector3(focus.x + ahead.x * reach * 0.55, focus.y, focus.z + ahead.z * reach * 0.55);
    // Whole texels, or the edges of the shadows crawl as the player moves.
    const texel = (reach * 2) / this.sun.shadow.mapSize.x;
    const side = new Vector3(0, 1, 0).cross(this.direction).normalize();
    const top = new Vector3().crossVectors(this.direction, side);
    const [u, v] = [centre.dot(side), centre.dot(top)];
    centre.addScaledVector(side, Math.round(u / texel) * texel - u);
    centre.addScaledVector(top, Math.round(v / texel) * texel - v);
    this.sun.target.position.copy(centre);
    this.sun.position.copy(centre).addScaledVector(this.direction, 450 + reach * 2);
    this.sun.target.updateMatrixWorld();
  }

  dispose(): void {
    this.environment?.dispose();
    this.pmrem.dispose();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
