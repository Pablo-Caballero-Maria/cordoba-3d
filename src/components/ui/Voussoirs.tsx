/**
 * The two-coloured voussoirs of the Mezquita's arches, as a horseshoe that fills up (progress) or as the
 * whole ring around the minimap.
 */
const point = (angle: number, radius: number): string =>
  `${(Math.sin(angle) * radius).toFixed(3)} ${(-Math.cos(angle) * radius).toFixed(3)}`;

function wedge(from: number, to: number, inner: number, outer: number): string {
  const big = to - from > Math.PI ? 1 : 0;
  return (
    `M${point(from, outer)}A${outer} ${outer} 0 ${big} 1 ${point(to, outer)}` +
    `L${point(to, inner)}A${inner} ${inner} 0 ${big} 0 ${point(from, inner)}Z`
  );
}

export function VoussoirRing({ pieces = 36, inner = 90 }: { pieces?: number; inner?: number }) {
  const turn = (Math.PI * 2) / pieces;
  return (
    <svg viewBox="-100 -100 200 200" aria-hidden className="size-full">
      {Array.from({ length: pieces }, (_, i) => (
        <path
          key={i}
          d={wedge((i - 0.5) * turn, (i + 0.5) * turn, inner, 100)}
          className={i % 2 ? "fill-[#ead9b4]" : "fill-[#a8322a]"}
        />
      ))}
    </svg>
  );
}

/** A horseshoe arch of voussoirs; the ones past `value` (0 to 1) are pale. */
export function VoussoirArch({
  value,
  pieces = 19,
  className,
}: {
  value: number;
  pieces?: number;
  className?: string;
}) {
  const half = (Math.PI * 2 * 0.62) / 2;
  const turn = (half * 2) / pieces;
  const lit = Math.round(value * pieces);
  return (
    <svg viewBox="-104 -104 208 168" aria-hidden className={className}>
      {Array.from({ length: pieces }, (_, i) => (
        <path
          key={i}
          d={wedge(-half + i * turn, -half + (i + 1) * turn, 62, 100)}
          className={
            "stroke-surface transition-[fill] duration-300 " +
            (i >= lit ? "fill-surface-2" : i % 2 ? "fill-[#ead9b4]" : "fill-[#a8322a]")
          }
          strokeWidth={1}
        />
      ))}
    </svg>
  );
}
