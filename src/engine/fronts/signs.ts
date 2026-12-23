/** How the signs of the shops and the plates of the streets are painted. */
import { hash } from "@/lib/world/geometry";
import { Trade } from "@/lib/world/styles";
import type { Painter } from "./boards";

/** Background, letters and font of a sign. */
type Style = readonly [ground: string, ink: string, font: string];

const SHOPS: readonly Style[] = [
  ["#f4f1ea", "#23262b", "600 %px system-ui, sans-serif"],
  ["#1f2a30", "#f2ede2", "500 %px system-ui, sans-serif"],
  ["#23563f", "#f3ead2", "700 %px Georgia, serif"],
  ["#8b1f24", "#f8efe2", "700 %px system-ui, sans-serif"],
  ["#e9e3d6", "#7a2b22", "700 %px Georgia, serif"],
  ["#274c77", "#f4f4ef", "600 %px system-ui, sans-serif"],
  ["#3a332c", "#e3c58e", "italic 600 %px Georgia, serif"],
];
const TAVERNS: readonly Style[] = [
  ["#4a2a1a", "#f0d9a8", "700 %px Georgia, serif"],
  ["#2b2420", "#f4ead6", "italic 600 %px Georgia, serif"],
  ["#f1e7d0", "#7b2d1e", "700 %px Georgia, serif"],
  ["#274335", "#efe2c0", "700 %px Georgia, serif"],
];

/** Writes a line as big as it fits. */
function write(
  pen: CanvasRenderingContext2D,
  text: string,
  font: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  let size = h;
  pen.font = font.replace("%", String(Math.round(size)));
  const wide = pen.measureText(text).width;
  if (wide > w) {
    size = Math.max((size * w) / wide, h * 0.42);
    pen.font = font.replace("%", String(Math.round(size)));
  }
  pen.fillText(text, x, y, w);
}

function cross(pen: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const arm = size / 3;
  pen.fillRect(x - arm / 2, y - size / 2, arm, size);
  pen.fillRect(x - size / 2, y - arm / 2, size, arm);
}

export function paintSign(text: string, trade: number): Painter {
  const luck = hash(text.length * 7.3 + text.charCodeAt(0) + text.charCodeAt(text.length - 1) * 3.1);
  const choose = (styles: readonly Style[]) => styles[Math.floor(luck * styles.length)];
  return (pen, width, height) => {
    const [ground, ink, font] =
      trade === Trade.Pharmacy
        ? (["#f3f6f1", "#127a3d", "700 %px system-ui, sans-serif"] as const)
        : choose(trade === Trade.Food ? TAVERNS : SHOPS);
    pen.fillStyle = ground;
    pen.fillRect(0, 0, width, height);
    pen.strokeStyle = ink;
    pen.globalAlpha = 0.35;
    pen.lineWidth = 2;
    pen.strokeRect(4, 4, width - 8, height - 8);
    pen.globalAlpha = 1;
    pen.fillStyle = ink;
    const mark = trade === Trade.Pharmacy ? height * 0.62 : 0;
    if (mark) cross(pen, height * 0.6, height / 2, mark);
    write(pen, text, font, width / 2 + mark * 0.6, height / 2 + 2, width - 36 - mark * 1.4, height * 0.56);
  };
}

/** The number of a portal: a white tile with blue figures. */
export const paintNumber =
  (number: number): Painter =>
  (pen, width, height) => {
    pen.fillStyle = "#f3f0e6";
    pen.fillRect(0, 0, width, height);
    pen.strokeStyle = "#2c4f93";
    pen.lineWidth = 5;
    pen.strokeRect(7, 7, width - 14, height - 14);
    pen.fillStyle = "#24427f";
    write(
      pen,
      String(number),
      "700 %px Georgia, serif",
      width / 2,
      height / 2 + 3,
      width - 34,
      height * 0.62,
    );
  };

/** The name of a street, on tiles as in the old town. */
export const paintStreet =
  (name: string): Painter =>
  (pen, width, height) => {
    pen.fillStyle = "#efeadd";
    pen.fillRect(0, 0, width, height);
    pen.strokeStyle = "rgba(90,80,60,0.28)";
    pen.lineWidth = 1.5;
    const tile = height / 2;
    for (let x = tile; x < width; x += tile) pen.strokeRect(x, -2, 0, height + 4);
    pen.strokeRect(-2, tile, width + 4, 0);
    pen.strokeStyle = "#2c4f93";
    pen.lineWidth = 6;
    pen.strokeRect(9, 9, width - 18, height - 18);
    pen.fillStyle = "#24427f";
    const font = "700 %px Georgia, serif";
    const words = name.toUpperCase().split(" ");
    if (name.length < 18 || words.length < 2) {
      write(pen, words.join(" "), font, width / 2, height / 2 + 3, width - 48, height * 0.44);
      return;
    }
    let cut = 1;
    const half = name.length / 2;
    while (cut < words.length - 1 && words.slice(0, cut + 1).join(" ").length <= half + 2) cut += 1;
    write(pen, words.slice(0, cut).join(" "), font, width / 2, height * 0.33, width - 48, height * 0.34);
    write(pen, words.slice(cut).join(" "), font, width / 2, height * 0.7, width - 48, height * 0.34);
  };
