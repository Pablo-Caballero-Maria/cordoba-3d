/** The combinations of Tailwind classes that repeat across the interface. */

type Tone = "brand" | "soft" | "ghost" | "danger";

const TONES: Record<Tone, string> = {
  brand: "bg-brand text-on-brand hover:bg-brand-strong",
  soft: "bg-surface-2 text-ink hover:bg-line",
  ghost: "text-ink hover:bg-surface-2",
  danger: "bg-brand-soft text-brand-strong hover:bg-line",
};

const PRESSABLE =
  "inline-flex cursor-pointer items-center justify-center transition-colors disabled:cursor-default disabled:opacity-50";

export function button(tone: Tone = "soft", extra = ""): string {
  return `${PRESSABLE} min-h-10 gap-2 rounded-lg px-4 py-2 font-bold ${TONES[tone]} ${extra}`;
}

/** A square button with only an icon, inside a panel. */
export function smallButton(extra = ""): string {
  return `${PRESSABLE} size-10 shrink-0 rounded-lg ${TONES.ghost} ${extra}`;
}

/** A round button with only an icon, over the scene. */
export function iconButton(active = false, extra = ""): string {
  const tone = active ? "bg-brand text-on-brand" : "bg-surface text-ink hover:bg-surface-2";
  return (
    "pointer-events-auto grid size-11 shrink-0 cursor-pointer place-items-center rounded-full shadow-panel " +
    `transition-colors ${tone} ${extra}`
  );
}

export function field(extra = ""): string {
  return (
    "min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink placeholder:text-muted " +
    `focus:border-brand focus:outline-none ${extra}`
  );
}

/** A sheet of plaster over the scene. */
export function card(extra = ""): string {
  return `rounded-2xl bg-surface text-ink shadow-panel ${extra}`;
}

/** Joins classes, leaving out what doesn't apply. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(" ");
