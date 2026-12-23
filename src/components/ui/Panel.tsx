"use client";
/** The drawer every panel opens in: on the right of a wide screen, from the bottom on a phone. */
import { X } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useRef, type ReactNode } from "react";

import { useGame } from "@/stores/game";
import { card, smallButton } from "./styles";

export function Panel({
  title,
  kicker,
  children,
}: {
  title: string;
  kicker?: ReactNode;
  children: ReactNode;
}) {
  const close = useGame((state) => state.close);
  const box = useRef<HTMLElement>(null);
  // The keyboard goes into the panel when it opens and back to the scene when it closes.
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
  }, []);
  return (
    <m.section
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-label={title}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      transition={{ duration: 0.18 }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
      className={card(
        "pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex max-h-[72dvh] flex-col overflow-hidden rounded-b-none " +
          "outline-none sm:inset-x-auto sm:top-20 sm:right-safe-right sm:bottom-safe-bottom sm:max-h-none sm:w-96 sm:rounded-b-2xl",
      )}
    >
      <header className="flex items-start gap-3 border-b border-line px-5 pt-4 pb-3">
        <div className="min-w-0 grow">
          {kicker && <div className="text-sm text-muted">{kicker}</div>}
          <h2 className="font-display text-2xl/tight font-bold text-balance">{title}</h2>
        </div>
        <button type="button" onClick={close} aria-label="Cerrar" className={smallButton("-mr-2")}>
          <X className="size-5" />
        </button>
      </header>
      <div className="grow overflow-y-auto overscroll-contain px-5 py-4 pb-safe-bottom">{children}</div>
    </m.section>
  );
}
