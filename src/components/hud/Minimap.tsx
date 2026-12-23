"use client";
/** The round map of the corner: it turns with the camera and its frame, of voussoirs, is the compass. */
import { useEffect, useRef } from "react";

import { worldFile } from "@/lib/world/address";
import { VoussoirRing } from "@/components/ui/Voussoirs";
import { CATEGORY_INFO } from "@/lib/game/places";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { useSettings } from "@/stores/settings";
import { usePicture } from "@/hooks/usePicture";

/** Metres of the plan's pictures per pixel (pipeline/src/cordoba_pipeline/imagery.py). */
const METRES = 2.5;
const SIZE = 176;

export function Minimap() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const ground = useSettings((state) => state.ground);
  const picture = usePicture(worldFile(ground === "photo" ? "overview.webp" : "plan.webp"));
  const toggle = useGame((state) => state.toggle);

  useEffect(() => {
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const { game, data, goal } = useGame.getState();
      const pen = canvas.current?.getContext("2d");
      if (!game || !data || !pen || !ring.current) return;
      const { position, mode, heading } = game.player;
      const scale = Math.min(devicePixelRatio, 2);
      const side = SIZE * scale;
      if (pen.canvas.width !== side) pen.canvas.width = pen.canvas.height = side;
      // Metres the map reaches from its centre: more when going fast or flying high.
      const up = position.y - game.collision.terrainAt(position.x, position.z);
      const reach = mode === "walk" ? 170 : mode === "drive" ? 300 : 260 + Math.min(up * 2.2, 1500);
      const zoom = side / 2 / reach;
      const { city } = data.info;
      const turn = game.rig.yaw + Math.PI;
      ring.current.style.transform = `rotate(${turn}rad)`;

      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.fillStyle = "#e9e2c9";
      pen.fillRect(0, 0, side, side);
      pen.translate(side / 2, side / 2);
      pen.rotate(turn);
      pen.scale(zoom, zoom);
      pen.translate(-position.x, -position.z);
      if (picture) pen.drawImage(picture, city.x, city.z, picture.width * METRES, picture.height * METRES);

      const dot = (x: number, z: number, radius: number, colour: string): void => {
        pen.beginPath();
        pen.arc(x, z, radius / zoom, 0, Math.PI * 2);
        pen.fillStyle = colour;
        pen.fill();
      };
      const { places } = useProgress.getState().progress;
      for (const place of data.places) {
        if (Math.abs(place.x - position.x) > reach || Math.abs(place.z - position.z) > reach) continue;
        dot(place.x, place.z, 5 * scale, "#fffdf8");
        dot(
          place.x,
          place.z,
          3.6 * scale,
          places[place.id] ? "#b9ab95" : CATEGORY_INFO[place.category].colour,
        );
      }
      for (const bus of game.buses.list) dot(bus.x, bus.z, 3 * scale, "#2f8f4e");
      if (goal) {
        // At the edge of the map when it is further than it shows.
        const [dx, dz] = [goal.x - position.x, goal.z - position.z];
        const fit = Math.min((reach * 0.86) / Math.max(Math.hypot(dx, dz), 1), 1);
        dot(position.x + dx * fit, position.z + dz * fit, 8 * scale, "#fffdf8");
        dot(position.x + dx * fit, position.z + dz * fit, 6 * scale, "#d99a1c");
      }
      // The player: an arrow towards where they look.
      pen.translate(position.x, position.z);
      pen.rotate(-heading + Math.PI);
      pen.scale(scale / zoom, scale / zoom);
      pen.beginPath();
      pen.moveTo(0, -11);
      pen.lineTo(7.5, 8);
      pen.lineTo(0, 4);
      pen.lineTo(-7.5, 8);
      pen.closePath();
      pen.fillStyle = "#a8322a";
      pen.strokeStyle = "#fffdf8";
      pen.lineWidth = 2;
      pen.fill();
      pen.stroke();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [picture]);

  return (
    <button
      type="button"
      onClick={() => toggle("map")}
      aria-label="Abrir el mapa de la ciudad"
      className="pointer-events-auto relative size-32 shrink-0 cursor-pointer rounded-full shadow-panel sm:size-48"
    >
      <canvas ref={canvas} className="absolute inset-[5%] size-[90%] rounded-full dark:brightness-75" />
      <div ref={ring} className="absolute inset-0">
        <VoussoirRing />
        <span className="absolute -top-1 left-1/2 grid size-6 -translate-x-1/2 place-items-center rounded-full bg-surface font-display text-sm font-bold text-brand">
          N
        </span>
      </div>
    </button>
  );
}
