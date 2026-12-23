import { cx } from "./styles";

/** Holds the place of something that is loading. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cx(
        "animate-shimmer rounded-lg bg-linear-to-r from-surface-2 via-line to-surface-2 bg-size-[200%_100%]",
        className,
      )}
    />
  );
}
