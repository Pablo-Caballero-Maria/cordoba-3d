"use client";
/** Joystick and buttons for a screen without a keyboard. */
import { ArrowDown, ArrowUp, ChevronsUp, Rabbit } from "lucide-react";
import { useRef, type PointerEvent } from "react";

import { useGame } from "@/stores/game";

const REACH = 46;

export function TouchControls() {
  const game = useGame((state) => state.game);
  const mode = useGame((state) => state.status?.mode ?? "walk");
  const knob = useRef<HTMLDivElement>(null);
  if (!game) return null;

  const move = (event: PointerEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    let [x, y] = [event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2];
    const length = Math.hypot(x, y);
    if (length > REACH) [x, y] = [(x / length) * REACH, (y / length) * REACH];
    game.input.push(x / REACH, -y / REACH);
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
  };
  const release = (): void => {
    game.input.push(0, 0);
    if (knob.current) knob.current.style.transform = "";
  };
  const hold = (name: "run" | "up" | "down") => ({
    onPointerDown: () => {
      game.input.hold(name, true);
      if (name === "up") game.player.jump();
    },
    onPointerUp: () => game.input.hold(name, false),
    onPointerCancel: () => game.input.hold(name, false),
    onPointerLeave: () => game.input.hold(name, false),
  });
  const pad =
    "pointer-events-auto grid size-14 touch-none select-none place-items-center rounded-full bg-surface/85 text-ink shadow-panel active:bg-brand active:text-on-brand";

  return (
    <div className="hidden pointer-coarse:contents">
      <div
        role="application"
        aria-label="Palanca de movimiento"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          move(event);
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        className="pointer-events-auto fixed bottom-24 left-6 grid size-32 touch-none place-items-center rounded-full bg-surface/45 shadow-panel"
      >
        <div ref={knob} className="size-14 rounded-full bg-surface shadow-panel" />
      </div>
      <div className="fixed right-6 bottom-24 flex flex-col items-center gap-3">
        {mode === "fly" ? (
          <>
            <button type="button" aria-label="Subir" className={pad} {...hold("up")}>
              <ArrowUp />
            </button>
            <button type="button" aria-label="Bajar" className={pad} {...hold("down")}>
              <ArrowDown />
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label={mode === "walk" ? "Saltar" : "Freno de mano"}
            className={pad}
            {...hold("up")}
          >
            <ChevronsUp />
          </button>
        )}
        <button type="button" aria-label="Correr" className={pad} {...hold("run")}>
          <Rabbit />
        </button>
      </div>
    </div>
  );
}
