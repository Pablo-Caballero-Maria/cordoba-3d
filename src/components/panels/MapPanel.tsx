"use client";
/** The whole city on a map that can be dragged and enlarged: to see what is where, and to travel. */
import { Footprints, LocateFixed, Minus, Plane, Plus, X } from "lucide-react";
import * as m from "motion/react-m";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

import { worldFile } from "@/lib/world/address";
import { setGoal, travelTo } from "@/components/game/actions";
import { CATEGORY_ICONS } from "@/components/ui/categories";
import { button, card, cx, iconButton } from "@/components/ui/styles";
import { usePicture } from "@/hooks/usePicture";
import { nearestTo, toScreen, toWorld, zoomAt, type MapView, type Size } from "@/lib/game/map-view";
import { CATEGORIES, CATEGORY_INFO, type Category, type Place } from "@/lib/game/places";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";
import { useSettings } from "@/stores/settings";

const METRES = 2.5;

interface Target {
  x: number;
  z: number;
  place?: Place;
}

export function MapPanel() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useGame.getState().status;
  const view = useRef<MapView>({ x: start?.x ?? 0, z: start?.z ?? 0, zoom: 0.45 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ moved: false, spread: 0 });
  const [target, setTarget] = useState<Target | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<Category>>(new Set());
  const ground = useSettings((state) => state.ground);
  const picture = usePicture(worldFile(ground === "photo" ? "overview.webp" : "plan.webp"));
  const close = useGame((state) => state.close);
  const open = useGame((state) => state.open);

  const size = useCallback((): Size => {
    const box = canvas.current;
    return { width: box?.clientWidth || 1, height: box?.clientHeight || 1 };
  }, []);

  useEffect(() => {
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const { game, data } = useGame.getState();
      const pen = canvas.current?.getContext("2d");
      if (!pen || !game || !data) return;
      const scale = Math.min(devicePixelRatio, 2);
      const box = size();
      const [width, height] = [Math.round(box.width * scale), Math.round(box.height * scale)];
      if (pen.canvas.width !== width || pen.canvas.height !== height)
        [pen.canvas.width, pen.canvas.height] = [width, height];
      const { zoom } = view.current;
      const { city } = data.info;
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.fillStyle = "#e9e2c9";
      pen.fillRect(0, 0, box.width, box.height);
      pen.imageSmoothingEnabled = zoom < 1.2;
      if (picture) {
        const [px, py] = toScreen(view.current, box, city.x, city.z);
        pen.drawImage(picture, px, py, picture.width * METRES * zoom, picture.height * METRES * zoom);
      }
      const dot = (at: { x: number; z: number }, radius: number, colour: string, edge = "#fffdf8"): void => {
        const [px, py] = toScreen(view.current, box, at.x, at.z);
        if (px < -20 || py < -20 || px > box.width + 20 || py > box.height + 20) return;
        pen.beginPath();
        pen.arc(px, py, radius, 0, Math.PI * 2);
        pen.fillStyle = colour;
        pen.strokeStyle = edge;
        pen.lineWidth = 1.5;
        pen.fill();
        pen.stroke();
      };
      const found = useProgress.getState().progress.places;
      const radius = Math.min(3 + zoom * 7, 8);
      for (const place of data.places) {
        if (!hidden.has(place.category))
          dot(place, radius, found[place.id] ? "#b9ab95" : CATEGORY_INFO[place.category].colour);
      }
      for (const bus of game.buses.list) dot(bus, radius * 0.7, bus.line.color);
      if (target) dot(target, radius + 4, "#d99a1c", "#2a211a");
      const [px, py] = toScreen(view.current, box, game.player.position.x, game.player.position.z);
      pen.translate(px, py);
      pen.rotate(Math.PI - game.player.heading);
      pen.beginPath();
      pen.moveTo(0, -14);
      pen.lineTo(9.5, 10);
      pen.lineTo(0, 5);
      pen.lineTo(-9.5, 10);
      pen.closePath();
      pen.fillStyle = "#a8322a";
      pen.strokeStyle = "#fffdf8";
      pen.lineWidth = 2.5;
      pen.fill();
      pen.stroke();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [picture, hidden, target, size]);

  // React's wheel listeners are passive: they can't stop the page from zooming.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const factor = Math.exp(-Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 100) * 0.0024);
      view.current = zoomAt(view.current, size(), event.clientX - box.left, event.clientY - box.top, factor);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [size]);

  const press = (event: PointerEvent<HTMLCanvasElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pointers.current.size) drag.current = { moved: false, spread: 0 };
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const move = (event: PointerEvent<HTMLCanvasElement>): void => {
    const pointer = pointers.current.get(event.pointerId);
    if (!pointer) return;
    const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
    if (Math.hypot(dx, dy) < 4 && !drag.current.moved) return;
    drag.current.moved = true;
    Object.assign(pointer, { x: event.clientX, y: event.clientY });
    const share = pointers.current.size;
    const { x, z, zoom } = view.current;
    view.current = { zoom, x: x - dx / zoom / share, z: z - dy / zoom / share };
    if (share === 2) {
      const [a, b] = [...pointers.current.values()];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      const box = event.currentTarget.getBoundingClientRect();
      const [mx, my] = [(a.x + b.x) / 2 - box.left, (a.y + b.y) / 2 - box.top];
      if (drag.current.spread)
        view.current = zoomAt(view.current, size(), mx, my, spread / drag.current.spread);
      drag.current.spread = spread;
    }
  };
  const release = (event: PointerEvent<HTMLCanvasElement>): void => {
    pointers.current.delete(event.pointerId);
    drag.current.spread = 0;
    if (drag.current.moved || event.type !== "pointerup") return;
    const box = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    const places = (useGame.getState().data?.places ?? []).filter((place) => !hidden.has(place.category));
    const place = nearestTo(places, view.current, size(), px, py, 18);
    const [x, z] = toWorld(view.current, size(), px, py);
    setTarget(place ? { x: place.x, z: place.z, place } : { x, z });
  };
  const enlarge = (factor: number): void => {
    const { width, height } = size();
    view.current = zoomAt(view.current, { width, height }, width / 2, height / 2, factor);
  };

  return (
    <m.section
      role="dialog"
      aria-label="Mapa de Córdoba"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="pointer-events-auto fixed inset-0 z-30 bg-bg"
    >
      <canvas
        ref={canvas}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing dark:brightness-75"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 pt-safe-top">
        <div className={card("pointer-events-auto max-w-[min(46rem,78vw)] overflow-x-auto p-1.5")}>
          <ul className="flex gap-1 sm:flex-wrap" aria-label="Qué se ve en el mapa">
            {CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category];
              const { many, colour } = CATEGORY_INFO[category];
              const shown = !hidden.has(category);
              return (
                <li key={category}>
                  <button
                    type="button"
                    aria-pressed={shown}
                    onClick={() => {
                      const next = new Set(hidden);
                      if (shown) next.add(category);
                      else next.delete(category);
                      setHidden(next);
                    }}
                    className={cx(
                      "flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold whitespace-nowrap hover:bg-surface-2",
                      !shown && "text-muted line-through opacity-60",
                    )}
                  >
                    <Icon className="size-4" style={{ color: shown ? colour : undefined }} />
                    {many}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <button type="button" onClick={close} aria-label="Cerrar el mapa" className={iconButton()}>
          <X className="size-5" />
        </button>
      </div>
      <div className="absolute right-safe-right bottom-safe-bottom flex flex-col gap-2">
        <button
          type="button"
          aria-label="Ir a donde estoy"
          onClick={() => {
            const { status } = useGame.getState();
            if (status) view.current = { ...view.current, x: status.x, z: status.z };
          }}
          className={iconButton()}
        >
          <LocateFixed className="size-5" />
        </button>
        <button type="button" aria-label="Acercar" onClick={() => enlarge(1.5)} className={iconButton()}>
          <Plus className="size-5" />
        </button>
        <button type="button" aria-label="Alejar" onClick={() => enlarge(1 / 1.5)} className={iconButton()}>
          <Minus className="size-5" />
        </button>
      </div>
      {target && (
        <div
          className={card(
            "absolute bottom-safe-bottom left-1/2 w-[min(24rem,72vw)] -translate-x-1/2 animate-rise p-4",
          )}
        >
          <p className="font-display text-xl/tight font-bold">{target.place?.name ?? "Este punto"}</p>
          {target.place && (
            <button
              type="button"
              onClick={() => target.place && open({ kind: "place", id: target.place.id })}
              className="cursor-pointer text-sm font-bold text-brand hover:underline"
            >
              {CATEGORY_INFO[target.place.category].one} · Saber más
            </button>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const { x, z, place } = target;
                setGoal({ x, z, name: place?.name ?? "Punto del mapa", place: place?.id });
                close();
              }}
              className={button("brand")}
            >
              <Footprints className="size-5" /> Llévame
            </button>
            <button type="button" onClick={() => travelTo(target)} className={button()}>
              <Plane className="size-5" /> Viajar allí
            </button>
          </div>
        </div>
      )}
    </m.section>
  );
}
