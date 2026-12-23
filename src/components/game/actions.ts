/** What several parts of the interface ask of the game. */
import type { View } from "@/lib/game/link";
import { toHash } from "@/lib/game/link";
import { useGame, type Goal } from "@/stores/game";

const DEGREES = 180 / Math.PI;

/** Draws the way to somewhere on the ground, or takes it away. */
export function setGoal(goal: Goal | null): void {
  const { game, notify } = useGame.getState();
  if (!game) return;
  const found = game.guideTo(goal);
  if (goal && !found) notify({ tone: "plain", title: "No hay camino a pie hasta allí", text: goal.name });
  useGame.setState({ goal: found ? goal : null });
}

/** Takes the player next to a point, looking at it. */
export function travelTo(target: { x: number; z: number }): void {
  const { game, data, close } = useGame.getState();
  if (!game || !data) return;
  const { mode } = game.player;
  close();
  if (mode === "fly") {
    game.go({ x: target.x, z: target.z + 85, up: 55, yaw: 180, pitch: -28, mode, hour: null });
    return;
  }
  const network = mode === "drive" ? data.drive : data.walk;
  const street = network.closest(target.x, target.z);
  const { x, z } = street && street.gap < 250 ? street : target;
  const yaw =
    Math.hypot(target.x - x, target.z - z) > 1 ? Math.atan2(target.x - x, target.z - z) * DEGREES : 180;
  game.go({ x, z, up: 0, yaw, pitch: 4, mode, hour: null });
}

export function shareLink(view: View): string {
  return `${location.origin}/${toHash(view)}`;
}

/** Shares the current view with the system's sheet, or copies its link. */
export async function shareView(): Promise<void> {
  const { game, notify, street } = useGame.getState();
  if (!game) return;
  const url = shareLink(game.view);
  history.replaceState(null, "", url);
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title: `Córdoba 3D · ${street || "la ciudad"}`, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    notify({ tone: "plain", title: "Enlace a esta vista copiado" });
  } catch (error) {
    // The player closed the sheet: nothing to say.
    if (error instanceof DOMException && error.name === "AbortError") return;
    notify({ tone: "plain", title: "Copia el enlace de la barra de direcciones" });
  }
}

/** Saves the scene as a picture. */
export async function takePhoto(): Promise<void> {
  const { game, notify, street } = useGame.getState();
  const blob = await game?.photo();
  if (!blob) return notify({ tone: "plain", title: "No se ha podido hacer la foto" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `cordoba-${(street || "vista").toLowerCase().replace(/[^\p{L}\d]+/gu, "-")}.jpg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  notify({ tone: "plain", title: "Foto guardada" });
}
