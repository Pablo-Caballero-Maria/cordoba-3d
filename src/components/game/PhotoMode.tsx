"use client";
/** Nothing but the scene and the shutter. */
import { Camera, Share2, X } from "lucide-react";

import { iconButton } from "@/components/ui/styles";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { shareView, takePhoto } from "./actions";

export function PhotoMode() {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-safe-bottom z-20 flex items-center justify-center gap-4">
      <button
        type="button"
        onClick={() => void shareView()}
        aria-label="Compartir esta vista"
        className={iconButton()}
      >
        <Share2 className="size-5" />
      </button>
      <button
        type="button"
        onClick={() => void takePhoto().then(() => useProgress.getState().addPhoto())}
        aria-label="Hacer la foto"
        className={iconButton(true, "size-16 ring-4 ring-surface")}
      >
        <Camera className="size-7" />
      </button>
      <button
        type="button"
        onClick={() => useGame.setState({ photo: false })}
        aria-label="Salir del modo foto"
        className={iconButton()}
      >
        <X className="size-5" />
      </button>
    </div>
  );
}
