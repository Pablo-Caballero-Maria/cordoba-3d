/** Keyboard, mouse, touch and gamepad, turned into what the player wants to do. */

export type Action =
  "jump" | "mode" | "interact" | "map" | "photo" | "horn" | "lights" | "help" | "search" | "pause";

const KEYS: Record<string, Action> = {
  Space: "jump",
  KeyV: "mode",
  KeyE: "interact",
  KeyM: "map",
  KeyP: "photo",
  KeyH: "horn",
  KeyL: "lights",
  Slash: "search",
  KeyB: "search",
  Escape: "pause",
};

interface Pointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
}

export class Input {
  /** What the finger on the joystick asks for: right and forwards, -1 to 1. */
  private stick = { x: 0, y: 0 };
  /** Held by the touch buttons. */
  private held = { run: false, up: false, down: false };
  onAction?: (action: Action) => void;
  onClick?: (x: number, y: number) => void;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, Pointer>();
  private look = { x: 0, y: 0, zoom: 0 };
  private pinch = 0;
  private readonly stop = new AbortController();
  private padButtons: boolean[] = [];

  constructor(private readonly element: HTMLElement) {
    const { signal } = this.stop;
    window.addEventListener("keydown", this.keyDown, { signal });
    window.addEventListener("keyup", (event) => this.keys.delete(event.code), { signal });
    window.addEventListener("blur", () => this.release(), { signal });
    element.addEventListener("pointerdown", this.pointerDown, { signal });
    element.addEventListener("pointermove", this.pointerMove, { signal });
    element.addEventListener("pointerup", this.pointerUp, { signal });
    element.addEventListener("pointercancel", this.pointerUp, { signal });
    element.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
    element.addEventListener("wheel", this.wheel, { signal, passive: false });
  }

  /** The joystick and the buttons of a touch screen. */
  push(x: number, y: number): void {
    this.stick = { x, y };
  }

  hold(name: "run" | "up" | "down", held: boolean): void {
    this.held[name] = held;
  }

  release(): void {
    this.keys.clear();
    this.pointers.clear();
    this.held = { run: false, up: false, down: false };
    this.stick = { x: 0, y: 0 };
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    // Space and the arrows would scroll or press the focused button.
    const overButton = event.target instanceof HTMLElement && event.target !== document.body;
    if (event.code === "Space" && overButton && event.target instanceof HTMLButtonElement) return;
    if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
    this.keys.add(event.code);
    const action = KEYS[event.code];
    if (action && !event.repeat) {
      if (action === "search") event.preventDefault();
      this.onAction?.(action);
    }
  };

  private readonly pointerDown = (event: PointerEvent): void => {
    this.element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    });
    this.pinch = 0;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 6) pointer.moved = true;
    if (this.pointers.size === 1) {
      const speed = event.pointerType === "touch" ? 0.0062 : 0.0042;
      this.look.x += dx * speed;
      this.look.y += dy * speed;
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch) this.look.zoom += (this.pinch - spread) * 0.01;
      this.pinch = spread;
    }
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    this.pinch = 0;
    if (pointer && !pointer.moved && event.type === "pointerup" && event.button === 0) {
      this.onClick?.(event.clientX, event.clientY);
    }
  };

  private readonly wheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.look.zoom += Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 120) * 0.004;
  };

  /** How much the camera has to turn and zoom since the last call. */
  takeLook(): { x: number; y: number; zoom: number } {
    const look = this.look;
    this.look = { x: 0, y: 0, zoom: 0 };
    return look;
  }

  get isLooking(): boolean {
    return this.pointers.size > 0;
  }

  private axis(positive: string[], negative: string[]): number {
    const down = (codes: string[]) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
    return down(positive) - down(negative);
  }

  /** What the player holds right now, from whatever they use. */
  read(): { x: number; y: number; run: boolean; up: boolean; down: boolean } {
    const pad = this.readPad();
    const x = this.axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]) + this.stick.x + pad.x;
    const y = this.axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]) + this.stick.y + pad.y;
    const length = Math.max(Math.hypot(x, y), 1);
    return {
      x: x / length,
      y: y / length,
      run: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.held.run || pad.run,
      up: this.keys.has("Space") || this.held.up || pad.up,
      down: this.keys.has("KeyQ") || this.keys.has("KeyC") || this.held.down || pad.down,
    };
  }

  private readPad(): { x: number; y: number; run: boolean; up: boolean; down: boolean } {
    const pad = navigator.getGamepads?.().find((found) => found?.connected);
    const idle = { x: 0, y: 0, run: false, up: false, down: false };
    if (!pad) return idle;
    const dead = (value: number) => (Math.abs(value) < 0.14 ? 0 : value);
    this.look.x += dead(pad.axes[2] ?? 0) * 0.045;
    this.look.y += dead(pad.axes[3] ?? 0) * 0.03;
    const buttons = pad.buttons.map((button) => button.pressed);
    const pressed = (i: number) => buttons[i] && !this.padButtons[i];
    if (pressed(0)) this.onAction?.("jump");
    if (pressed(2)) this.onAction?.("interact");
    if (pressed(3)) this.onAction?.("mode");
    if (pressed(9)) this.onAction?.("pause");
    this.padButtons = buttons;
    return { x: dead(pad.axes[0]), y: -dead(pad.axes[1]), run: buttons[7], up: buttons[0], down: buttons[1] };
  }

  dispose(): void {
    this.stop.abort();
  }
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}
