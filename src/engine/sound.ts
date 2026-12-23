/** The game's few sounds, made on the spot with Web Audio: no files to download. Off until the player asks. */

export class Sound {
  private context?: AudioContext;
  private master?: GainNode;
  private rain?: GainNode;
  private engine?: { tone: OscillatorNode; gain: GainNode };
  private stepAt = 0;
  private on = false;

  /** Browsers only allow sound after a click or a key: call it from one. */
  setOn(on: boolean): void {
    this.on = on;
    if (on && !this.context) this.open();
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.context.currentTime, 0.05);
      if (on) void this.context.resume();
    }
  }

  private open(): void {
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.master.connect(context.destination);
    const noise = context.createBufferSource();
    noise.buffer = whiteNoise(context, 3);
    noise.loop = true;
    const soften = context.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = 1400;
    this.rain = context.createGain();
    this.rain.gain.value = 0;
    noise.connect(soften).connect(this.rain).connect(this.master);
    noise.start();
    const tone = context.createOscillator();
    tone.type = "sawtooth";
    const muffle = context.createBiquadFilter();
    muffle.type = "lowpass";
    muffle.frequency.value = 260;
    const gain = context.createGain();
    gain.gain.value = 0;
    tone.connect(muffle).connect(gain).connect(this.master);
    tone.start();
    this.engine = { tone, gain };
  }

  /** Every frame: the rain, the engine of the car or the drone, and the steps. */
  update(state: {
    mode: "walk" | "drive" | "fly";
    speed: number;
    rain: number;
    time: number;
    grounded: boolean;
  }): void {
    if (!this.on || !this.context || !this.engine || !this.rain) return;
    const now = this.context.currentTime;
    this.rain.gain.setTargetAtTime(state.rain * 0.16, now, 0.4);
    const [pitch, volume] =
      state.mode === "drive"
        ? [38 + state.speed * 3.1, 0.13 + Math.min(state.speed / 200, 0.1)]
        : state.mode === "fly"
          ? [128 + state.speed * 0.7, 0.05]
          : [40, 0];
    this.engine.tone.frequency.setTargetAtTime(pitch, now, 0.08);
    this.engine.gain.gain.setTargetAtTime(volume, now, 0.1);
    if (state.mode === "walk" && state.grounded && state.speed > 0.8 && state.time > this.stepAt) {
      this.stepAt = state.time + (state.speed > 5 ? 0.29 : 0.47);
      this.burst(0.05, 900 + Math.random() * 500, 0.16);
    }
  }

  private burst(length: number, frequency: number, volume: number): void {
    if (!this.context || !this.master) return;
    const source = this.context.createBufferSource();
    source.buffer = whiteNoise(this.context, length);
    const filter = this.context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(volume, this.context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.context.currentTime + length);
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
  }

  private note(frequency: number, at: number, length: number, type: OscillatorType, volume: number): void {
    if (!this.context || !this.master) return;
    const start = this.context.currentTime + at;
    const tone = this.context.createOscillator();
    tone.type = type;
    tone.frequency.value = frequency;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(gain).connect(this.master);
    tone.start(start);
    tone.stop(start + length);
  }

  /** A Phrygian flourish for a place discovered; longer when it finishes a route. */
  chime(big = false): void {
    if (!this.on) return;
    const notes = big ? [329.6, 349.2, 415.3, 440, 493.9, 659.3] : [329.6, 415.3, 493.9];
    notes.forEach((frequency, i) => this.note(frequency, i * 0.085, 0.9, "triangle", 0.22));
  }

  horn(): void {
    if (!this.on) return;
    for (const frequency of [392, 494]) this.note(frequency, 0, 0.45, "square", 0.07);
  }

  dispose(): void {
    void this.context?.close();
  }
}

function whiteNoise(context: AudioContext, seconds: number): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
