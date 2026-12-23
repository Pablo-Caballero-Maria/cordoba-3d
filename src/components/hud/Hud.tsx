"use client";
/** Everything around the scene while playing. */
import {
  Camera,
  CircleQuestionMark,
  Map,
  Search,
  Settings,
  Share2,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { shareView } from "@/components/game/actions";
import { iconButton } from "@/components/ui/styles";
import { useGame, type PanelKind } from "@/stores/game";
import { useSettings } from "@/stores/settings";
import { Labels } from "./Labels";
import { Minimap } from "./Minimap";
import { ModeSwitch } from "./ModeSwitch";
import { Notices } from "./Notices";
import { TouchControls } from "./TouchControls";
import { Tracker } from "./Tracker";
import { WherePlate } from "./WherePlate";

const TOOLS: { kind: Exclude<PanelKind, "place" | "building" | "stop">; name: string; icon: LucideIcon }[] = [
  { kind: "search", name: "Buscar (B)", icon: Search },
  { kind: "map", name: "Mapa (M)", icon: Map },
  { kind: "routes", name: "Rutas y logros", icon: Trophy },
  { kind: "settings", name: "Ajustes", icon: Settings },
  { kind: "account", name: "Tu partida", icon: UserRound },
  { kind: "help", name: "Cómo se juega", icon: CircleQuestionMark },
];

export function Hud() {
  const panel = useGame((state) => state.panel?.kind);
  const toggle = useGame((state) => state.toggle);
  const labels = useSettings((state) => state.labels);
  return (
    <div className="pointer-events-none fixed inset-0 z-10">
      {labels && <Labels />}
      <div className="absolute top-safe-top left-safe-left flex flex-col items-start gap-2">
        <WherePlate />
        <Tracker />
      </div>
      <nav
        aria-label="Herramientas"
        className="absolute top-safe-top right-safe-right flex max-w-[34vw] flex-wrap justify-end gap-2 sm:max-w-none"
      >
        {TOOLS.map(({ kind, name, icon: Icon }) => (
          <button
            key={kind}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={panel === kind}
            onClick={() => toggle(kind)}
            className={iconButton(panel === kind)}
          >
            <Icon className="size-5" />
          </button>
        ))}
        <button
          type="button"
          title="Modo foto (P)"
          aria-label="Modo foto"
          onClick={() => useGame.setState({ photo: true, panel: null })}
          className={iconButton()}
        >
          <Camera className="size-5" />
        </button>
        <button
          type="button"
          title="Compartir esta vista"
          aria-label="Compartir esta vista"
          onClick={() => void shareView()}
          className={iconButton()}
        >
          <Share2 className="size-5" />
        </button>
      </nav>
      <div className="absolute inset-x-0 top-20 flex justify-center max-sm:top-88">
        <Notices />
      </div>
      <div className="absolute bottom-safe-bottom left-safe-left pointer-coarse:top-40 pointer-coarse:bottom-auto">
        <Minimap />
      </div>
      <div className="absolute inset-x-0 bottom-safe-bottom flex justify-center">
        <ModeSwitch />
      </div>
      <TouchControls />
    </div>
  );
}
