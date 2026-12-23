"use client";
/** Starts the game on a canvas and keeps it in step with the settings, the progress and the weather. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type RefObject } from "react";

import { loadGameData } from "@/engine/data";
import type { Game, Status } from "@/engine/game";
import type { Action } from "@/engine/input";
import { lower, type QualityLevel } from "@/engine/quality";
import { fromHash, toHash, type View } from "@/lib/game/link";
import { CATEGORY_INFO, seenFrom } from "@/lib/game/places";
import { experience, levelOf } from "@/lib/game/progress";
import { PATIO_GOAL, ROUTES, routeProgress } from "@/lib/game/routes";
import { whereName } from "@/lib/game/where";
import { WEATHER_PRESETS, fetchWeather } from "@/lib/game/weather";
import { readStored, store } from "@/lib/storage";
import { setGoal } from "@/components/game/actions";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { useSettings } from "@/stores/settings";

const LAST_VIEW_KEY = "cordoba-last";
/** What is behind the title: the Roman bridge and the Mezquita from the south bank. */
const TITLE: View = { x: 150, z: 205, up: 34, yaw: 205, pitch: -7, mode: "fly", hour: null };

export const lastView = (): View | null => fromHash(readStored(LAST_VIEW_KEY) ?? "");

/** How to go on after losing the graphics card, while the player doesn't choose another quality. */
interface Rescue {
  chosen: QualityLevel | "auto";
  level: QualityLevel;
  times: number;
}

/** Returns what the canvas must have as its key: a WebGL context can't be used by two renderers. */
export function useEngine(canvas: RefObject<HTMLCanvasElement | null>): string {
  const quality = useSettings((state) => state.quality);
  const ground = useSettings((state) => state.ground);
  const choice = useSettings((state) => state.weather);
  const sound = useSettings((state) => state.sound);
  const game = useGame((state) => state.game);
  const hour = useGame((state) => state.hour);
  const playing = useGame((state) => state.playing);
  const found = useProgress((state) => state.progress.places);
  const [rescue, setRescue] = useState<Rescue | null>(null);
  const level = rescue?.chosen === quality ? rescue.level : quality;
  const life = `${quality} ${rescue?.times ?? 0}`;

  useEffect(() => {
    const surface = canvas.current;
    let running: Game | undefined;
    let gone = false;
    const start = async (): Promise<void> => {
      // three.js and the engine arrive after the page has been painted.
      const [data, { Game }] = await Promise.all([loadGameData(), import("@/engine/game")]);
      if (gone || !surface) return;
      const state = useGame.getState();
      const view = state.game ? state.game.view : (fromHash(location.hash) ?? TITLE);
      const options = {
        quality: level === "auto" ? undefined : level,
        hour: state.hour ?? view.hour,
        view,
      };
      running = new Game(surface, data, { onStatus, onAction, onPick }, options);
      running.setPlaying(state.playing);
      useGame.setState({ game: running, data, hour: options.hour });
      running.start();
      // To move around and measure from the console while developing.
      if (process.env.NODE_ENV === "development") Object.assign(window, { game: running, useGame });
    };
    start().catch((error: unknown) => {
      console.error(error);
      // The title says what has happened and offers to try again.
      if (!gone)
        useGame.setState({ failed: error instanceof Error ? error.message : String(error), playing: false });
    });
    const resize = (): void => running?.resize();
    const leave = (): void => {
      if (running && useGame.getState().playing) store(LAST_VIEW_KEY, toHash(running.view));
    };
    // The card has run out of memory or has started again. Browsers don't always give a lost context back, so
    // the game goes on in a new canvas, once the card has had time to let go of the old one.
    let wait: ReturnType<typeof setTimeout>;
    const revive = (): void => {
      if (!running) return;
      const { quality: before } = running;
      wait = setTimeout(() => {
        setRescue((last) => ({ chosen: quality, level: lower(before), times: (last?.times ?? 0) + 1 }));
        useGame.getState().notify({
          title: "La tarjeta gráfica se ha quedado sin memoria",
          text: "Seguimos con un poco menos de detalle. Puedes cambiarlo en los ajustes.",
          tone: "plain",
        });
      }, 800);
    };
    surface?.addEventListener("webglcontextlost", revive);
    window.addEventListener("resize", resize);
    window.addEventListener("pagehide", leave);
    return () => {
      gone = true;
      clearTimeout(wait);
      surface?.removeEventListener("webglcontextlost", revive);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pagehide", leave);
      running?.dispose();
    };
  }, [canvas, quality, level, life]);

  useEffect(() => game?.setGround(ground), [game, ground]);
  useEffect(() => game?.sound.setOn(sound && playing), [game, sound, playing]);
  useEffect(() => game?.setFound(new Set(Object.keys(found))), [game, found]);
  useEffect(() => game?.setHour(hour), [game, hour]);
  useEffect(() => game?.setPlaying(playing), [game, playing]);

  const { data: report } = useQuery({
    queryKey: ["weather"],
    queryFn: ({ signal }) => fetchWeather(signal),
    refetchInterval: 15 * 60_000,
    staleTime: 10 * 60_000,
  });
  useEffect(() => {
    useGame.setState({ weather: report ?? null });
    if (!game) return;
    const sky = choice === "real" ? report : WEATHER_PRESETS[choice];
    if (!sky) return;
    const { clouds, rain, fog } = sky;
    game.setWeather({ clouds, rain, fog, wind: Math.min((report?.wind ?? 10) / 50, 1) });
  }, [game, report, choice]);
  return life;
}

let asked = { x: Infinity, z: Infinity, at: 0 };
let counted = 0;

function onStatus(status: Status): void {
  const { game, data, playing, goal } = useGame.getState();
  useGame.setState({ status });
  if (!game || !data) return;
  const now = performance.now();
  if (now - asked.at > 500 && Math.hypot(status.x - asked.x, status.z - asked.z) > 6) {
    asked = { x: status.x, z: status.z, at: now };
    // Under a roof the street outside doesn't matter.
    const indoors = game.isIndoors;
    void game.client
      .streetAt(status.x, status.z)
      .then((street) =>
        useGame.setState({ street: whereName(indoors ? "" : street, status, data.bridges, data.places) }),
      );
  }
  if (!playing || status.readiness === 0) return;
  // Not every step: each time the saved game is written again.
  if (status.travelled < counted) counted = 0;
  if (status.travelled - counted > 60) {
    useProgress.getState().addDistance(status.mode, Math.round(status.travelled - counted));
    counted = status.travelled;
  }
  discover(status);
  if (goal && !goal.route && Math.hypot(goal.x - status.x, goal.z - status.z) < 12) {
    useGame.getState().notify({ tone: "plain", text: "Has llegado", title: goal.name });
    setGoal(null);
  }
}

/** Notes the places in sight, and tells what they give. */
function discover(status: Status): void {
  const { data, game, notify } = useGame.getState();
  if (!data || !game) return;
  const store = useProgress.getState();
  const fresh = seenFrom(data.places, status).filter((place) => !store.progress.places[place.id]);
  for (const place of fresh) {
    const before = levelOf(experience(useProgress.getState().progress, data.places));
    const finished = store.discover(place, data.places);
    if (!finished) continue;
    const { one, points } = CATEGORY_INFO[place.category];
    notify({ tone: "place", text: `${one} · lugar descubierto`, title: place.name, points });
    game.sound.chime(finished.length > 0);
    for (const id of finished) {
      const route = [...ROUTES, PATIO_GOAL].find((known) => known.id === id);
      if (route) notify({ tone: "route", text: "Ruta completada", title: route.name, points: route.points });
    }
    const after = levelOf(experience(useProgress.getState().progress, data.places));
    if (after.level > before.level) {
      notify({ tone: "route", text: `Nivel ${after.level}`, title: after.rank });
    }
  }
  if (fresh.length) followRoute();
}

/** On to the next stop of the route when the last one has been found. */
function followRoute(): void {
  const { goal, data } = useGame.getState();
  if (!goal?.place) return;
  const { places } = useProgress.getState().progress;
  if (!places[goal.place]) return;
  const route = ROUTES.find((known) => known.id === goal.route);
  const next = route && routeProgress(route, new Set(Object.keys(places))).next;
  const place = data?.places.find((known) => known.id === next);
  setGoal(
    place && route ? { x: place.x, z: place.z, name: place.name, place: place.id, route: route.id } : null,
  );
}

function onAction(action: Action): void {
  const state = useGame.getState();
  const { game, playing, panel, photo } = state;
  if (!game || !playing) return;
  if (action === "mode")
    game.setMode(({ walk: "drive", drive: "fly", fly: "walk" } as const)[game.player.mode]);
  else if (action === "map") state.toggle("map");
  else if (action === "search") state.toggle("search");
  else if (action === "help") state.toggle("help");
  else if (action === "photo") useGame.setState({ photo: !photo, panel: null });
  else if (action === "pause") {
    if (photo) useGame.setState({ photo: false });
    else if (panel) state.close();
    else state.open({ kind: "settings" });
  } else if (action === "interact") {
    const near = game.nearby();
    if (near) onPick(near);
  }
}

function onPick(pick: ReturnType<Game["nearby"]>): void {
  const { open, close, playing, photo } = useGame.getState();
  if (!playing || photo) return;
  if (pick) open(pick);
  else close();
}
