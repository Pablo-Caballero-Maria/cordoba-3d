/** The game: puts the city, the sky, the player and everything that moves together, frame by frame. */
import {
  NeutralToneMapping,
  PCFShadowMap,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

import type { Lead } from "@/lib/game/guide";
import type { View } from "@/lib/game/link";
import type { Place } from "@/lib/game/places";
import { atHour, localHour, sunPosition } from "@/lib/game/sun";
import { busesAt, dayType, type DayType } from "@/lib/game/transit";
import { smoothstep } from "@/lib/world/geometry";
import type { GroundMode } from "@/lib/world/paint";
import type { Owner } from "@/lib/world/tile";
import { WorldClient } from "@/worker/client";
import { Cast } from "./actors/people";
import { Player, type Mode } from "./actors/player";
import { Buses, Passers, Traffic } from "./actors/streetlife";
import { createVehicleMaterial } from "./actors/vehicles";
import { Beacons } from "./beacons";
import { CameraRig } from "./camera";
import { Collision } from "./collision";
import type { GameData } from "./data";
import { Fronts } from "./fronts";
import { Rooftops } from "./rooftops";
import { Highlight } from "./highlight";
import { Input, type Action } from "./input";
import { createKitMaterial } from "./kit";
import { Landmarks } from "./landmarks";
import { createShared } from "./materials/shared";
import { Mirror, waterNear } from "./mirror";
import { Occlusion } from "./occlusion";
import { Sight } from "./sight";
import { Picture } from "./picture";
import { Props } from "./props";
import { Grass } from "./plants/grass";
import { Vegetation } from "./plants";
import { Pace } from "./pace";
import { QUALITIES, guessQuality, type QualityLevel } from "./quality";
import { Rain } from "./rain";
import { Ribbon } from "./ribbon";
import { CLEAR, Sky, type Weather } from "./sky";
import { Sound } from "./sound";
import { START } from "./start";
import { World } from "./world";

/** What the interface shows, told a few times per second. */
export interface Status {
  x: number;
  z: number;
  mode: Mode;
  /** Metres per second. */
  speed: number;
  /** Metres over the ground. */
  up: number;
  /** Metres over the sea. */
  altitude: number;
  hour: number;
  /** Following a route: what is left of it. */
  lead: Lead | null;
  travelled: number;
  /** 0 to 1: how much of the surroundings is on the scene. */
  readiness: number;
}

export type Pick =
  | { kind: "building"; owner: Owner; x: number; z: number }
  | { kind: "stop"; stop: number }
  | { kind: "place"; id: string };

export interface GameEvents {
  onStatus?: (status: Status) => void;
  onAction?: (action: Action) => void;
  onPick?: (pick: Pick | null) => void;
}

/** A name to show over the scene, in pixels of the canvas. */
export interface Label {
  id: string;
  name: string;
  kind: "place" | "stop";
  category?: Place["category"];
  found: boolean;
  x: number;
  y: number;
  distance: number;
}

export interface GameOptions {
  quality?: QualityLevel;
  ground?: GroundMode;
  hour?: number | null;
  weather?: Partial<Weather>;
  view?: View;
}

const DEGREES = Math.PI / 180;

export class Game {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly shared = createShared();
  readonly input: Input;
  readonly world: World;
  readonly collision: Collision;
  readonly player: Player;
  readonly rig: CameraRig;
  readonly sky: Sky;
  readonly client: WorldClient;
  readonly vegetation: Vegetation;
  readonly grass: Grass;
  readonly props: Props;
  readonly fronts: Fronts;
  readonly rooftops: Rooftops;
  readonly landmarks: Landmarks;
  readonly cast: Cast;
  readonly traffic: Traffic;
  readonly passers: Passers;
  readonly buses: Buses;
  readonly beacons: Beacons;
  readonly ribbon: Ribbon;
  readonly sound = new Sound();
  readonly quality: QualityLevel;
  /** The last touches to the image; a modest machine does without them. */
  private readonly picture?: Picture;
  private readonly mirror?: Mirror;
  private readonly sight = new Sight();
  private readonly occlusion: Occlusion;
  private weather: Weather = { ...CLEAR };
  /** The hour the player chose, or null for the real one. */
  private hour: number | null;
  /** While something covers the scene, the player doesn't move. */
  private frozen = false;
  private readonly rain = new Rain();
  private readonly highlight = new Highlight();
  private readonly paint = createVehicleMaterial(this.shared);
  private readonly kit: ReturnType<typeof createKitMaterial>;
  private found: ReadonlySet<string> = new Set();
  private lead: Lead | null = null;
  /** Where the player has been sent, until its ground has loaded. */
  private arriving: View | null = null;
  private sheltered = false;
  private readonly pace = new Pace();
  private time = 0;
  private last = 0;
  private slow = 0;
  private disposed = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly data: GameData,
    private readonly events: GameEvents = {},
    options: GameOptions = {},
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      // Where the image has a last stage, that stage smooths the edges.
      antialias: options.quality === "low" || isTouch(),
      reversedDepthBuffer: true,
      powerPreference: "high-performance",
    });
    this.quality =
      options.quality ?? guessQuality(graphicsCard(this.renderer), navigator.hardwareConcurrency, isTouch());
    this.hour = options.hour ?? null;
    Object.assign(this.weather, options.weather);
    const settings = QUALITIES[this.quality];
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.shadowMap.enabled = settings.shadows > 0;
    this.renderer.shadowMap.type = PCFShadowMap;

    this.client = new WorldClient(data.info.tiles);
    const sharpness = this.renderer.capabilities.getMaxAnisotropy();
    this.world = new World(this.scene, data.info, this.client, this.shared, settings, sharpness);
    this.world.setMode(options.ground ?? "real");
    this.kit = createKitMaterial(this.shared, settings.materials ? this.world.library : undefined);
    this.collision = new Collision(this.world);
    this.sky = new Sky(this.scene, this.renderer, this.shared);
    if (settings.shade)
      this.picture = new Picture(this.renderer, 4, settings.shade, this.shared.uNight, this.sky.balance);
    this.sky.sun.castShadow = settings.shadows > 0;
    this.sky.sun.shadow.mapSize.setScalar(settings.shadows || 1);
    this.cast = new Cast(this.shared);
    this.player = new Player(this.collision, this.cast, this.paint);
    const library = settings.materials ? this.world.library : undefined;
    this.vegetation = new Vegetation(this.world, this.shared, settings.trees, settings.leaves, library);
    this.grass = new Grass(this.collision, this.shared, this.world.ground, settings.grass, settings.blades);
    this.props = new Props(
      this.world,
      this.collision,
      this.kit,
      this.paint,
      data.transit.stops,
      settings.props,
    );
    this.fronts = new Fronts(this.world, this.kit, this.shared, settings.detail);
    this.rooftops = new Rooftops(this.world, this.kit, Math.min(settings.detail * 4, 420));
    this.traffic = new Traffic(data.drive, this.collision, this.paint, settings.cars, this.sight);
    this.passers = new Passers(
      data.walk,
      this.collision,
      this.cast,
      settings.people,
      settings.detail / 3,
      this.sight,
    );
    this.buses = new Buses(this.collision, this.paint, this.sight);
    this.landmarks = new Landmarks(
      this.world,
      this.collision,
      this.kit,
      this.shared,
      data.landmarks,
      data.bridges,
      this.client,
    );
    const hideables = [this.vegetation, this.props, this.fronts, this.rooftops];
    this.occlusion = new Occlusion(this.world, this.collision, hideables);
    this.beacons = new Beacons(data.places, this.collision);
    this.ribbon = new Ribbon(this.collision);
    this.scene.add(
      this.player.object,
      this.vegetation.group,
      this.grass.group,
      this.props.group,
      this.fronts.group,
      this.rooftops.group,
      this.traffic.group,
      this.passers.crowd.group,
      this.buses.mesh,
      this.landmarks.group,
      this.beacons.group,
      this.ribbon.mesh,
      this.rain.mesh,
      this.highlight.mesh,
    );
    if (settings.mirror)
      this.mirror = new Mirror(this.renderer, this.world.mirror, [
        this.grass.group,
        this.fronts.group,
        this.rooftops.group,
        this.passers.crowd.group,
        this.beacons.group,
        this.ribbon.mesh,
        this.rain.mesh,
        this.highlight.mesh,
      ]);
    this.world.onChange = () => {
      this.vegetation.refresh();
      this.grass.refresh();
      this.props.refresh();
      this.fronts.refresh();
      this.rooftops.refresh();
    };
    this.rig = new CameraRig(this.collision, 1);
    this.input = new Input(canvas);
    this.input.onAction = this.act;
    this.input.onClick = (x, y) => this.events.onPick?.(this.pick(x, y));
    this.resize();
    this.go(options.view ?? START);
    void this.world.loadBackdrop();
    void this.world.loadLights();
    void this.vegetation
      .load(this.renderer, sharpness)
      .catch((error: unknown) => console.warn("No trees", error));
    void this.cast
      .load(this.client, settings.materials === 1024 ? 1024 : 512, sharpness)
      .catch((error: unknown) => console.warn("No people", error));
    void this.world.loadMaterials().catch((error: unknown) => console.warn("No materials", error));
  }

  private readonly act = (action: Action): void => {
    if (action === "jump" && !this.frozen) this.player.jump();
    if (action === "horn") this.sound.horn();
    this.events.onAction?.(action);
  };

  setMode(mode: Mode): void {
    this.player.setMode(mode);
    this.rig.cut();
  }

  setHour(hour: number | null): void {
    this.hour = hour;
  }

  setWeather(weather: Weather): void {
    this.weather = weather;
  }

  /** Before that, behind the title, there is nobody in the street to move. */
  setPlaying(playing: boolean): void {
    this.frozen = !playing;
  }

  setGround(mode: GroundMode): void {
    this.world.setMode(mode);
  }

  setFound(found: ReadonlySet<string>): void {
    this.found = found;
    this.beacons.setFound(found);
  }

  /** Draws the way to a point along the streets, or takes it away. Returns whether there is one. */
  guideTo(goal: { x: number; z: number } | null): boolean {
    const path = goal ? this.data.walk.route(this.player.position, goal) : [];
    // From the end of the last street to the very place.
    if (goal && path.length) path.push(goal.x, goal.z);
    this.ribbon.set(path);
    if (!path.length) this.lead = null;
    return path.length > 0;
  }

  /** Takes the player to a view. */
  go(view: View): void {
    this.player.mode = view.mode;
    this.player.position.set(view.x, this.world.hillAt(view.x, view.z) + view.up, view.z);
    this.player.velocity.set(0, 0, 0);
    this.rig.yaw = view.yaw * DEGREES;
    this.rig.pitch = view.pitch * DEGREES;
    this.arriving = view;
    this.settle();
  }

  /** Puts the player on the floor as soon as there is one. */
  private settle(): void {
    const view = this.arriving;
    if (!view) return;
    if (this.world.exists(view.x, view.z) && !this.world.has(view.x, view.z)) return;
    const ground = this.collision.terrainAt(view.x, view.z);
    // On a bridge there are two floors: the link says which one.
    const near = view.up > 0.3 ? ground + view.up : this.collision.floorAt(view.x, view.z, ground + 14);
    const onDeck =
      near - ground < 13.5 && near > ground + 0.3 && !this.collision.blocked(view.x, near + 1, view.z);
    if (view.mode === "fly") this.player.teleport(view.x, view.z, ground + Math.max(view.up, 1.5));
    else this.player.teleport(view.x, view.z, onDeck ? near : undefined, view.yaw * DEGREES);
    this.player.heading = view.yaw * DEGREES;
    this.rig.cut();
    this.arriving = null;
  }

  /** The current view, to share it. */
  get view(): View {
    const { position, mode } = this.player;
    return {
      x: position.x,
      z: position.z,
      up: position.y - this.collision.terrainAt(position.x, position.z),
      yaw: (((this.rig.yaw / DEGREES) % 360) + 360) % 360,
      pitch: this.rig.pitch / DEGREES,
      mode,
      hour: this.hour,
    };
  }

  start(): void {
    this.last = performance.now();
    this.renderer.setAnimationLoop(this.tick);
  }

  resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    const [width, height] = [Math.max(clientWidth, 1), Math.max(clientHeight, 1)];
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, QUALITIES[this.quality].pixelRatio) * this.pace.share,
    );
    this.renderer.setSize(width, height, false);
    const { x, y } = this.renderer.getDrawingBufferSize(new Vector2());
    this.picture?.resize(x, y);
    this.mirror?.resize();
    this.rig.resize(width / height);
  }

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    const passed = (now - this.last) / 1000;
    const dt = Math.min(passed, 0.1);
    this.last = now;
    // While the city loads the pace says nothing about the graphics card.
    if (this.world.loading || passed > 1) this.pace.forget();
    else if (this.pace.note(passed)) this.resize();
    this.time += dt;
    this.shared.uTime.value = this.time;

    const wish = this.input.read();
    if (!this.frozen && !this.arriving) this.player.update(wish, this.rig.yaw, dt);
    this.rig.update(this.player, this.input.takeLook(), this.input.isLooking, dt);
    // Against a wall the camera ends up in the player's neck: better to see through their eyes.
    this.player.object.visible = !this.frozen && (this.player.mode !== "walk" || this.rig.distance > 1.7);

    this.shared.uFocus.value.copy(this.player.position);
    this.landmarks.animate(this.time);
    this.beacons.animate(this.time);
    this.updateStreets(dt);
    this.rain.update(this.time, this.weather.rain, this.weather.wind, this.sheltered, this.rig.camera);
    const { mode, speed, grounded } = this.player;
    this.sound.update({ mode, speed, grounded, rain: this.weather.rain, time: this.time });
    this.slow -= dt;
    if (this.slow <= 0) {
      this.slow = 0.2;
      this.everyNow();
    }
    const height = this.rig.camera.position.y - this.groundLevel;
    this.sky.sun.aim(this.sky.direction, Math.max(height, 0));
    this.draw();
  };

  private draw(): void {
    this.occlusion.update(this.rig.camera.position);
    this.grass.cull(this.rig.camera);
    if (this.mirror) {
      this.world.showWater(false);
      this.mirror.render(this.scene, this.rig.camera);
      this.world.showWater(true);
    }
    if (this.picture) this.picture.render(this.scene, this.rig.camera);
    else this.renderer.render(this.scene, this.rig.camera);
  }

  private get groundLevel(): number {
    return this.collision.terrainAt(this.player.position.x, this.player.position.z);
  }

  /** Traffic and passers-by: fewer of them at night, none when the player flies high. */
  private updateStreets(dt: number): void {
    const { position } = this.player;
    const hour = this.localHour;
    const awake = 0.12 + 0.88 * smoothstep(6, 8.5, hour) * (1 - smoothstep(21.5, 24, hour));
    const height = position.y - this.groundLevel;
    this.sight.aim(this.rig.camera, this.sky.direction, typeof this.mirror?.level === "number");
    this.traffic.update(position, dt, height < 400 ? awake : 0);
    this.passers.update(
      position,
      dt,
      height < 70 ? awake * (1 - this.weather.rain * 0.6) : 0,
      this.rig.camera.position,
    );
    this.buses.update(busesAt(this.data.transit, this.day, hour * 3600), position, dt);
  }

  get isIndoors(): boolean {
    const { x, y, z } = this.player.position;
    return this.player.mode === "walk" && this.collision.covered(x, y + 2, z);
  }

  /** The moment that is shown: now, or today at the hour the player chose. */
  get date(): Date {
    return this.hour === null ? new Date() : atHour(new Date(), this.hour);
  }

  get day(): DayType {
    return dayType(this.date);
  }

  get localHour(): number {
    return this.hour ?? localHour(new Date());
  }

  private everyNow(): void {
    this.settle();
    const { altitude, azimuth } = sunPosition(this.date);
    this.sky.update(altitude, azimuth, this.weather, this.time);
    if (this.weather.rain > 0.85 && Math.random() < 0.02) this.sky.flash();
    const { position, mode, speed, travelled } = this.player;
    const up = position.y - this.groundLevel;
    this.world.update(position, up);
    this.vegetation.update(position, up > 60 ? 3200 : 1500);
    this.grass.update(position, up);
    this.props.update(position);
    this.fronts.update(position, up);
    this.rooftops.update(position);
    this.landmarks.update(position, up);
    this.occlusion.refresh();
    this.beacons.update(position);
    this.lead = this.ribbon.update(position, this.time);
    const eye = this.rig.camera.position;
    // Only with the river in view, and never at the cost of the sharpness of everything else.
    if (this.mirror) {
      const reach = up < 300 && this.pace.share > 0.8 ? 170 + up * 8 : 0;
      const ahead = this.rig.camera.getWorldDirection(new Vector3());
      const waterAt = (x: number, z: number) => this.collision.waterAt(x, z);
      this.mirror.level = reach ? waterNear(waterAt, eye, ahead, reach) : null;
    }
    this.sheltered = this.weather.rain > 0 && this.collision.covered(eye.x, eye.y, eye.z);
    this.events.onStatus?.({
      x: position.x,
      z: position.z,
      mode,
      speed,
      up,
      altitude: position.y + this.data.info.baseHeight,
      hour: this.localHour,
      lead: this.lead,
      travelled,
      readiness: this.arriving ? 0 : this.world.readiness(position),
    });
  }

  /** What is at a point of the screen: the sign of a bus stop or a building. */
  private pick(clientX: number, clientY: number): Pick | null {
    const box = this.canvas.getBoundingClientRect();
    const spot = new Vector3(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
      0.5,
    ).unproject(this.rig.camera);
    const from = this.rig.camera.position;
    const hit = this.collision.cast(from, spot.sub(from).normalize(), 2500);
    this.highlight.hide();
    if (!hit) return null;
    const { stops } = this.data.transit;
    const stop = stops.findIndex(([, x, z]) => Math.hypot(x - hit.x, z - hit.z) < 2.2);
    if (stop >= 0) return { kind: "stop", stop };
    if (!hit.view || hit.volume === undefined) return null;
    const index = hit.view.data.footprints.owner[hit.volume];
    const owner = hit.view.data.owners[index];
    if (!owner) return null;
    this.highlight.show(hit.view, index);
    return { kind: "building", owner, x: hit.x, z: hit.z };
  }

  clearPick(): void {
    this.highlight.hide();
  }

  /** The nearest thing to look at: a place whose surroundings the player is in, or a bus stop. */
  nearby(): Pick | null {
    const { x, z } = this.player.position;
    const near = this.data.places
      .map((place) => ({ place, gap: Math.hypot(place.x - x, place.z - z) }))
      .filter(({ place, gap }) => gap < place.reach)
      .sort((a, b) => a.gap - b.gap)[0];
    const stop = this.data.transit.stops.findIndex(([, sx, sz]) => Math.hypot(sx - x, sz - z) < 6);
    if (stop >= 0) return { kind: "stop", stop };
    return near ? { kind: "place", id: near.place.id } : null;
  }

  /** The names around the player, where they are on the screen. */
  labels(most: number): Label[] {
    const { position } = this.player;
    const { clientWidth, clientHeight } = this.canvas;
    const reach = position.y - this.groundLevel > 40 ? 1400 : 150;
    const near: { gap: number; label: Omit<Label, "x" | "y">; at: Vector3 }[] = [];
    for (const place of this.data.places) {
      const gap = Math.hypot(place.x - position.x, place.z - position.z);
      if (gap > (this.found.has(place.id) ? reach / 2 : reach)) continue;
      const { id, name, category } = place;
      const label = { id, name, category, kind: "place" as const, found: this.found.has(id), distance: gap };
      near.push({ gap, label, at: new Vector3(place.x, 0, place.z) });
    }
    this.data.transit.stops.forEach(([name, x, z], i) => {
      const gap = Math.hypot(x - position.x, z - position.z);
      if (gap > 45) return;
      near.push({
        gap,
        label: { id: String(i), name, kind: "stop", found: true, distance: gap },
        at: new Vector3(x, 0, z),
      });
    });
    near.sort((a, b) => a.gap - b.gap);
    const shown: Label[] = [];
    for (const { label, at } of near) {
      if (shown.length >= most) break;
      const top =
        label.kind === "stop"
          ? this.collision.terrainAt(at.x, at.z) + 3.1
          : this.collision.floorAt(at.x, at.z, 1e5) + 5.4;
      at.setY(top).project(this.rig.camera);
      // The depth is reversed: in front of the camera it goes from 1 to 0.
      if (at.z <= 0 || Math.abs(at.x) > 1.05 || Math.abs(at.y) > 1.05) continue;
      const spot = { ...label, x: ((at.x + 1) / 2) * clientWidth, y: ((1 - at.y) / 2) * clientHeight };
      // The nearest names win: the ones that would cover them wait.
      if (!shown.some((other) => overlap(spot, other))) shown.push(spot);
    }
    return shown;
  }

  /** The scene as a picture. */
  photo(): Promise<Blob | null> {
    this.draw();
    return new Promise((resolve) => this.canvas.toBlob(resolve, "image/jpeg", 0.93));
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.mirror?.dispose();
    this.input.dispose();
    this.sound.dispose();
    const parts = [
      this.world,
      this.player,
      this.sky,
      this.vegetation,
      this.grass,
      this.props,
      this.landmarks,
      this.traffic,
      this.passers,
      this.cast,
      this.buses,
      this.beacons,
      this.ribbon,
      this.rain,
      this.highlight,
      this.paint,
      this.kit,
      this.client,
      this.renderer,
    ];
    this.picture?.dispose();
    for (const part of parts) part.dispose();
  }
}

/** Whether two names would touch, from how long they are. */
function overlap(a: Label, b: Label): boolean {
  const half = (label: Label): number => (label.name.length + 8) * 3.9 + 8;
  return Math.abs(a.y - b.y) < 27 && Math.abs(a.x - b.x) < half(a) + half(b);
}

export function graphicsCard(renderer: WebGLRenderer): string {
  const gl = renderer.getContext();
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
}

const isTouch = (): boolean => matchMedia("(pointer: coarse)").matches;
