import { beforeEach, describe, expect, it } from "vitest";

import { emptyProgress } from "@/lib/game/progress";
import { ROUTES } from "@/lib/game/routes";
import { useGame } from "@/stores/game";
import { PROGRESS_KEY, useProgress } from "@/stores/progress";
import { DEFAULT_SETTINGS, SETTINGS_KEY, readSettings, useSettings } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { places } from "../world";

beforeEach(() => {
  useProgress.setState({ progress: emptyProgress() });
  useGame.setState(useGame.getInitialState());
  useSettings.setState(useSettings.getInitialState());
});

describe("the settings", () => {
  it("are remembered", () => {
    useSettings.getState().set({ ground: "drawn", sound: true });
    useSettings.setState(DEFAULT_SETTINGS);
    useSettings.getState().load();
    expect(useSettings.getState()).toMatchObject({ ground: "drawn", sound: true, quality: "auto" });
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).not.toHaveProperty("load");
  });

  it("survive a value from another version", () => {
    expect(readSettings('{"quality":"ultra","sound":true}')).toEqual({ ...DEFAULT_SETTINGS, sound: true });
    expect(readSettings("{")).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("the theme", () => {
  it("is light until it is changed, and is remembered", () => {
    document.documentElement.removeAttribute("data-theme");
    useThemeStore.getState().sync();
    expect(document.documentElement.dataset.theme).toBe("light");
    useThemeStore.getState().toggle();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("cordoba-theme")).toBe("dark");
  });
});

describe("the progress", () => {
  const { discover, addDistance, addPhoto, join, load, clear } = useProgress.getState();

  it("notes a place once and finishes its route with the last one", () => {
    const [route] = ROUTES;
    const stops = route.stops.map((id) => places.find((place) => place.id === id)!);
    const last = stops.pop()!;
    for (const stop of stops) expect(discover(stop, places)).toEqual([]);
    expect(discover(last, places)).toEqual([route.id]);
    expect(discover(last, places)).toBeNull();
    expect(useProgress.getState().progress.routes).toHaveProperty(route.id);
  });

  it("is kept in the browser", () => {
    addDistance("walk", 250);
    addPhoto();
    useProgress.setState({ progress: emptyProgress() });
    load();
    expect(useProgress.getState().progress).toMatchObject({ distance: { walk: 250 }, photos: 1 });
    localStorage.setItem(PROGRESS_KEY, "{broken");
    load();
    expect(useProgress.getState().progress).toEqual(emptyProgress());
  });

  it("is joined with the cloud's, and cleared", () => {
    addDistance("fly", 10);
    join({ ...emptyProgress(), places: { sinagoga: "2026-01-01" } });
    expect(useProgress.getState().progress).toMatchObject({
      places: { sinagoga: "2026-01-01" },
      distance: { fly: 10 },
    });
    clear();
    expect(useProgress.getState().progress).toEqual(emptyProgress());
  });
});

describe("the game's state", () => {
  it("opens one panel at a time and closes it with the same button", () => {
    const { open, toggle } = useGame.getState();
    toggle("map");
    toggle("search");
    expect(useGame.getState().panel).toEqual({ kind: "search" });
    toggle("search");
    expect(useGame.getState().panel).toBeNull();
    open({ kind: "place", id: "sinagoga" });
    expect(useGame.getState().panel).toEqual({ kind: "place", id: "sinagoga" });
  });

  it("keeps the last four notices", () => {
    for (let i = 0; i < 6; i++) useGame.getState().notify({ tone: "plain", title: `Aviso ${i}` });
    const { notices, dismiss } = useGame.getState();
    expect(notices.map(({ title }) => title)).toEqual(["Aviso 2", "Aviso 3", "Aviso 4", "Aviso 5"]);
    dismiss(notices[0].key);
    expect(useGame.getState().notices).toHaveLength(3);
  });
});
