"use client";
/** The names of the places around, each over its own. Moved by hand every frame: React would be too slow. */
import { useEffect, useRef } from "react";

import { formatDistance } from "@/lib/game/places";
import { useGame } from "@/stores/game";

const MOST = 7;

export function Labels() {
  const box = useRef<HTMLDivElement>(null);
  const open = useGame((state) => state.open);

  useEffect(() => {
    const items = [...(box.current?.children ?? [])] as HTMLButtonElement[];
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const { game, panel } = useGame.getState();
      const labels = game && panel?.kind !== "map" ? game.labels(MOST) : [];
      items.forEach((item, i) => {
        const label = labels[i];
        item.hidden = !label;
        if (!label) return;
        item.style.transform = `translate(-50%, -100%) translate(${label.x.toFixed(1)}px, ${label.y.toFixed(1)}px)`;
        item.style.opacity = String(Math.min(1, 1.25 - label.distance / 320));
        const text = `${label.name} · ${formatDistance(label.distance)}`;
        if (item.textContent !== text) item.textContent = text;
        item.dataset.kind = label.kind;
        item.dataset.id = label.id;
        item.dataset.found = String(label.found);
      });
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: MOST }, (_, i) => (
        <button
          key={i}
          type="button"
          hidden
          tabIndex={-1}
          onClick={({ currentTarget: { dataset } }) =>
            open(
              dataset.kind === "stop"
                ? { kind: "stop", stop: Number(dataset.id) }
                : { kind: "place", id: dataset.id ?? "" },
            )
          }
          className="pointer-events-auto absolute top-0 left-0 cursor-pointer rounded-md bg-brand px-2 py-0.5 text-sm font-bold whitespace-nowrap text-on-brand tabular-nums shadow-panel will-change-transform data-[found=true]:bg-surface data-[found=true]:text-ink data-[kind=stop]:bg-patio data-[kind=stop]:text-surface"
        />
      ))}
    </div>
  );
}
