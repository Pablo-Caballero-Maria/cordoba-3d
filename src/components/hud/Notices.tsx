"use client";
/** What has just happened: a place discovered, a route finished, a new level. */
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect } from "react";

import { cx } from "@/components/ui/styles";
import { useGame, type Notice } from "@/stores/game";

const TONES: Record<Notice["tone"], string> = {
  plain: "bg-surface text-ink",
  place: "bg-surface text-ink",
  route: "bg-brand text-on-brand",
};

export function Notices() {
  const notices = useGame((state) => state.notices);
  return (
    <div role="status" className="pointer-events-none flex flex-col items-center gap-2">
      <AnimatePresence>
        {notices.map((notice) => (
          <Item key={notice.key} notice={notice} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function Item({ notice }: { notice: Notice }) {
  const dismiss = useGame((state) => state.dismiss);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(notice.key), notice.tone === "route" ? 7000 : 4200);
    return () => clearTimeout(timer);
  }, [dismiss, notice]);
  return (
    <m.div
      layout
      initial={{ opacity: 0, y: -18, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22 }}
      className={cx("flex items-center gap-4 rounded-xl px-5 py-2.5 shadow-panel", TONES[notice.tone])}
    >
      <div>
        {notice.text && <p className="text-sm opacity-75">{notice.text}</p>}
        <p className="font-display text-xl/tight font-bold">{notice.title}</p>
      </div>
      {notice.points !== undefined && (
        <span className={cx("font-bold tabular-nums", notice.tone !== "route" && "text-brand")}>
          +{notice.points}
        </span>
      )}
    </m.div>
  );
}
