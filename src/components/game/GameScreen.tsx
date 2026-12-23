"use client";
/** The game's page: the scene, and over it the title, the interface or the camera. */
import { AnimatePresence } from "motion/react";
import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";

import { Hud } from "@/components/hud/Hud";
import { useCloudSave } from "@/hooks/useAccount";
import { useEngine } from "@/hooks/useEngine";
import { useGame, type Panel } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { useSettings } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { PhotoMode } from "./PhotoMode";
import { StartScreen } from "./StartScreen";

const AccountPanel = dynamic(() =>
  import("@/components/panels/AccountPanel").then((file) => file.AccountPanel),
);
const BuildingPanel = dynamic(() =>
  import("@/components/panels/BuildingPanel").then((file) => file.BuildingPanel),
);
const HelpPanel = dynamic(() => import("@/components/panels/HelpPanel").then((file) => file.HelpPanel));
const MapPanel = dynamic(() => import("@/components/panels/MapPanel").then((file) => file.MapPanel));
const PlacePanel = dynamic(() => import("@/components/panels/PlacePanel").then((file) => file.PlacePanel));
const RoutesPanel = dynamic(() => import("@/components/panels/RoutesPanel").then((file) => file.RoutesPanel));
const SearchPanel = dynamic(() => import("@/components/panels/SearchPanel").then((file) => file.SearchPanel));
const SettingsPanel = dynamic(() =>
  import("@/components/panels/SettingsPanel").then((file) => file.SettingsPanel),
);
const StopPanel = dynamic(() => import("@/components/panels/StopPanel").then((file) => file.StopPanel));

function content(panel: Panel) {
  switch (panel.kind) {
    case "account":
      return <AccountPanel />;
    case "building":
      return <BuildingPanel owner={panel.owner} />;
    case "help":
      return <HelpPanel />;
    case "map":
      return <MapPanel />;
    case "place":
      return <PlacePanel id={panel.id} />;
    case "routes":
      return <RoutesPanel />;
    case "search":
      return <SearchPanel />;
    case "settings":
      return <SettingsPanel />;
    case "stop":
      return <StopPanel stop={panel.stop} />;
  }
}

export function GameScreen() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useGame((state) => state.playing);
  const photo = useGame((state) => state.photo);
  const panel = useGame((state) => state.panel);
  const quality = useSettings((state) => state.quality);

  useEffect(() => {
    useSettings.getState().load();
    useProgress.getState().load();
    useThemeStore.getState().sync();
  }, []);
  useEngine(canvas);
  useCloudSave();

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#c9d6de] select-none">
      {/* A new canvas for each quality: a WebGL context can't be used by two renderers. */}
      <canvas
        key={quality}
        ref={canvas}
        aria-label="La ciudad de Córdoba en 3D"
        className="size-full touch-none"
      />
      {playing && !photo && <Hud />}
      {playing && photo && <PhotoMode />}
      <AnimatePresence mode="wait">
        {playing && !photo && panel && <div key={panel.kind}>{content(panel)}</div>}
      </AnimatePresence>
      <AnimatePresence>{!playing && <StartScreen key="start" />}</AnimatePresence>
    </main>
  );
}
