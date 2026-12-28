/**
 * effects.ts — stereo effects for one instrument: chorus, flanger, driven
 * amplifier, echo and room, each computed sample by sample.
 *
 * Every effect works in place on blocks of any size and keeps a fixed amount of
 * memory, so the same code serves an offline render, the web player and a game.
 * No Node or browser API is used here.
 */

/** Two copies of the sound whose pitch drifts in opposite ways, one per side. */
export interface ChorusSettings {
  kind: "chorus";
  delay: number; // centre delay, seconds
  depth: number; // how far the delay swings either way, seconds
  rate: number; // swings per second
  mix: number; // 0..1 level of the drifting copy
}

/** A very short swept delay fed back into itself: a moving comb of notches. */
export interface FlangerSettings {
  kind: "flanger";
  shortest: number; // seconds
  longest: number; // seconds
  period: number; // seconds for one full sweep
  resonance: number; // 0..0.95 regeneration
  mix: number; // 0..1
  keepBelow: number; // Hz; lower frequencies pass untouched (0 = flange everything)
}

/** The whole part through one overdriven amplifier, so the notes of a chord mix in it. */
export interface DriveSettings {
  kind: "drive";
  drive: number; // 1 = barely coloured; 4 = crunchy
  speaker: number; // Hz, loudspeaker roll-off
  level: number; // output gain
}

/** Echo crossing from side to side, darker at each repeat. */
export interface EchoSettings {
  kind: "echo";
  time: number; // seconds
  feedback: number; // 0..0.95
  mix: number; // 0..1
}

/** Room: eight delay lines feeding each other. Meant for instruments, not for drums. */
export interface RoomSettings {
  kind: "room";
  seconds: number; // time to fall by 60 dB
  before: number; // seconds of silence before the room answers
  mix: number; // 0..1
}

export type EffectSettings = ChorusSettings | FlangerSettings | DriveSettings | EchoSettings | RoomSettings;

export interface StereoEffect {
  /** Process a block in place. State carries over to the next block. */
  process(left: Float32Array, right: Float32Array): void;
}

const clamp = (value: number, low: number, high: number): number => (Number.isFinite(value) ? Math.min(Math.max(value, low), high) : low);
/** Coefficient of a one-pole low-pass at `frequency`. */
const smoothing = (frequency: number, sampleRate: number): number => 1 - Math.exp((-2 * Math.PI * frequency) / sampleRate);

/** Circular memory read at a fractional distance behind the write position. */
class DelayLine {
  private readonly samples: Float32Array;
  private position = 0;
  constructor(longest: number) {
    this.samples = new Float32Array(Math.ceil(longest) + 3);
  }
  /** Value written `distance` (>= 1) samples before the next write. */
  read(distance: number): number {
    const size = this.samples.length;
    let place = this.position - distance;
    if (place < 0) place += size;
    const index = Math.floor(place);
    const fraction = place - index;
    const next = index + 1 === size ? 0 : index + 1;
    return this.samples[index] * (1 - fraction) + this.samples[next] * fraction;
  }
  /** Same, for a whole number of samples: no interpolation to pay for. */
  readWhole(distance: number): number {
    const place = this.position - distance;
    return this.samples[place < 0 ? place + this.samples.length : place];
  }
  write(value: number): void {
    this.samples[this.position] = value;
    this.position = this.position + 1 === this.samples.length ? 0 : this.position + 1;
  }
}

class ChorusEffect implements StereoEffect {
  private readonly lines: [DelayLine, DelayLine];
  private readonly centre: number;
  private readonly depth: number;
  private readonly step: number;
  private readonly mix: number;
  private phase = 0;
  constructor(settings: ChorusSettings, sampleRate: number) {
    this.centre = Math.max(clamp(settings.delay, 0.001, 0.05) * sampleRate, 2);
    this.depth = Math.min(clamp(settings.depth, 0, 0.02) * sampleRate, this.centre - 1);
    this.step = (2 * Math.PI * clamp(settings.rate, 0, 10)) / sampleRate;
    this.mix = clamp(settings.mix, 0, 1);
    this.lines = [new DelayLine(this.centre + this.depth), new DelayLine(this.centre + this.depth)];
  }
  process(left: Float32Array, right: Float32Array): void {
    const dry = 1 - 0.3 * this.mix;
    for (let index = 0; index < left.length; index++) {
      this.lines[0].write(left[index]);
      this.lines[1].write(right[index]);
      const swing = this.depth * Math.sin(this.phase);
      left[index] = dry * left[index] + this.mix * this.lines[0].read(this.centre + 1 + swing);
      right[index] = dry * right[index] + this.mix * this.lines[1].read(this.centre + 1 - swing);
      this.phase += this.step;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
    }
  }
}

class FlangerEffect implements StereoEffect {
  private readonly lines: [DelayLine, DelayLine];
  private readonly low: [number, number] = [0, 0];
  private readonly shortest: number;
  private readonly span: number;
  private readonly step: number;
  private readonly resonance: number;
  private readonly mix: number;
  private readonly split: number;
  private phase = 0;
  constructor(settings: FlangerSettings, sampleRate: number) {
    this.shortest = Math.max(clamp(settings.shortest, 0.0001, 0.02) * sampleRate, 1);
    this.span = Math.max(clamp(settings.longest, 0.0001, 0.02) * sampleRate - this.shortest, 0);
    this.step = (2 * Math.PI) / (clamp(settings.period, 0.05, 60) * sampleRate);
    this.resonance = clamp(settings.resonance, 0, 0.95);
    this.mix = clamp(settings.mix, 0, 1);
    this.split = settings.keepBelow > 0 ? smoothing(settings.keepBelow, sampleRate) : 0;
    this.lines = [new DelayLine(this.shortest + this.span), new DelayLine(this.shortest + this.span)];
  }
  process(left: Float32Array, right: Float32Array): void {
    const sides = [left, right];
    for (let index = 0; index < left.length; index++) {
      for (let side = 0; side < 2; side++) {
        const input = sides[side][index];
        this.low[side] += this.split * (input - this.low[side]);
        const high = input - this.low[side];
        const sweep = 0.5 - 0.5 * Math.cos(this.phase + side * 0.9); // the two sides never sweep together
        const swept = this.lines[side].read(this.shortest + this.span * sweep);
        this.lines[side].write(high + this.resonance * swept);
        sides[side][index] = this.low[side] + high * (1 - 0.4 * this.mix) + this.mix * swept;
      }
      this.phase += this.step;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
    }
  }
}

class DriveEffect implements StereoEffect {
  private readonly state = [new Float64Array(3), new Float64Array(3)];
  private readonly drive: number;
  private readonly level: number;
  private readonly speaker: number;
  private readonly rumble: number;
  constructor(settings: DriveSettings, sampleRate: number) {
    this.drive = clamp(settings.drive, 0.01, 50);
    this.level = clamp(settings.level, 0, 10);
    this.speaker = smoothing(clamp(settings.speaker, 200, 0.45 * sampleRate), sampleRate);
    this.rumble = smoothing(90, sampleRate);
  }
  process(left: Float32Array, right: Float32Array): void {
    const bias = 0.12; // a slightly lopsided curve gives even harmonics too
    const rest = Math.tanh(bias);
    [left, right].forEach((samples, side) => {
      const state = this.state[side];
      for (let index = 0; index < samples.length; index++) {
        const pushed = Math.tanh(samples[index] * this.drive + bias) - rest;
        state[0] += this.speaker * (pushed - state[0]);
        state[1] += this.speaker * (state[0] - state[1]);
        state[2] += this.rumble * (state[1] - state[2]);
        samples[index] = this.level * (state[1] - state[2]);
      }
    });
  }
}

class EchoEffect implements StereoEffect {
  private readonly lines: [DelayLine, DelayLine];
  private readonly distance: number;
  private readonly feedback: number;
  private readonly mix: number;
  private readonly tone: number;
  private darkLeft = 0;
  private darkRight = 0;
  constructor(settings: EchoSettings, sampleRate: number) {
    this.distance = Math.max(Math.round(clamp(settings.time, 0.001, 4) * sampleRate), 1);
    this.feedback = clamp(settings.feedback, 0, 0.95);
    this.mix = clamp(settings.mix, 0, 1);
    this.tone = smoothing(3000, sampleRate);
    this.lines = [new DelayLine(this.distance), new DelayLine(this.distance)];
  }
  process(left: Float32Array, right: Float32Array): void {
    for (let index = 0; index < left.length; index++) {
      this.darkLeft += this.tone * (this.lines[0].readWhole(this.distance) - this.darkLeft);
      this.darkRight += this.tone * (this.lines[1].readWhole(this.distance) - this.darkRight);
      this.lines[0].write(left[index] + this.feedback * this.darkRight);
      this.lines[1].write(right[index] + this.feedback * this.darkLeft);
      left[index] += this.mix * this.darkRight;
      right[index] += this.mix * this.darkLeft;
    }
  }
}

/** Mutually prime lengths, samples at 44.1 kHz, so that the echoes never line up. */
const ROOM_LENGTHS = [1493, 1747, 2011, 2293, 2609, 2917, 3251, 3607];

class RoomEffect implements StereoEffect {
  private readonly lines: DelayLine[];
  private readonly lengths: number[];
  private readonly gains: number[];
  private readonly low = new Float64Array(ROOM_LENGTHS.length);
  private readonly out = new Float64Array(ROOM_LENGTHS.length);
  private readonly before: [DelayLine, DelayLine];
  private readonly wait: number;
  private readonly mix: number;
  private readonly tone: number;
  constructor(settings: RoomSettings, sampleRate: number) {
    const seconds = clamp(settings.seconds, 0.1, 20);
    this.lengths = ROOM_LENGTHS.map((length) => Math.round((length * sampleRate) / 44100));
    this.gains = this.lengths.map((length) => 10 ** ((-3 * length) / sampleRate / seconds));
    this.lines = this.lengths.map((length) => new DelayLine(length));
    this.wait = Math.max(Math.round(clamp(settings.before, 0, 0.5) * sampleRate), 1);
    this.before = [new DelayLine(this.wait), new DelayLine(this.wait)];
    this.mix = clamp(settings.mix, 0, 1);
    this.tone = smoothing(4200, sampleRate);
  }
  process(left: Float32Array, right: Float32Array): void {
    const count = this.lines.length;
    const { low, out } = this;
    for (let index = 0; index < left.length; index++) {
      const delayedLeft = this.before[0].readWhole(this.wait);
      const delayedRight = this.before[1].readWhole(this.wait);
      this.before[0].write(left[index]);
      this.before[1].write(right[index]);
      let sum = 0;
      for (let line = 0; line < count; line++) {
        low[line] += this.tone * (this.lines[line].readWhole(this.lengths[line]) - low[line]);
        out[line] = low[line] * this.gains[line];
        sum += out[line];
      }
      const shared = (2 * sum) / count; // Householder mix: spreads the energy, adds none
      for (let line = 0; line < count; line++) this.lines[line].write(out[line] - shared + 0.35 * (line & 1 ? delayedRight : delayedLeft));
      left[index] += this.mix * (out[0] + out[2] - out[4] + out[6]);
      right[index] += this.mix * (out[1] + out[3] - out[5] + out[7]);
    }
  }
}

export function createEffect(settings: EffectSettings, sampleRate: number): StereoEffect {
  switch (settings.kind) {
    case "chorus": return new ChorusEffect(settings, sampleRate);
    case "flanger": return new FlangerEffect(settings, sampleRate);
    case "drive": return new DriveEffect(settings, sampleRate);
    case "echo": return new EchoEffect(settings, sampleRate);
    case "room": return new RoomEffect(settings, sampleRate);
  }
}

/** Several effects one after the other. */
export function createEffectChain(settings: readonly EffectSettings[], sampleRate: number): StereoEffect {
  const chain = settings.map((one) => createEffect(one, sampleRate));
  return { process: (left, right) => { for (const effect of chain) effect.process(left, right); } };
}

/** Echo time for a fraction of a beat: 0.75 is the dotted eighth. */
export const beatsToSeconds = (beats: number, beatsPerMinute: number): number => (beats * 60) / beatsPerMinute;

/**
 * Starting points in the spirit of late-1980s post-punk records. The pedal
 * ranges are documented (flanger delay from 1 ms, sweep 0.1-16 s; digital echo
 * 12.5-800 ms); the exact values are our own estimates, not a transcription of
 * anybody's knobs. When computing time matters, share one room between the
 * instruments instead of giving each its own: it is the costliest effect.
 */
export const EFFECT_PRESETS = {
  shimmeringGuitar: (beatsPerMinute: number): EffectSettings[] => [
    { kind: "chorus", delay: 0.008, depth: 0.0024, rate: 0.6, mix: 0.75 },
    { kind: "echo", time: beatsToSeconds(0.75, beatsPerMinute), feedback: 0.35, mix: 0.3 },
    { kind: "room", seconds: 2.4, before: 0.028, mix: 0.4 },
  ],
  flangedGuitar: (): EffectSettings[] => [
    { kind: "chorus", delay: 0.007, depth: 0.0016, rate: 0.7, mix: 0.5 },
    { kind: "flanger", shortest: 0.001, longest: 0.006, period: 6, resonance: 0.45, mix: 0.5, keepBelow: 0 },
    { kind: "room", seconds: 2.4, before: 0.028, mix: 0.35 },
  ],
  flangedBass: (): EffectSettings[] => [
    { kind: "flanger", shortest: 0.001, longest: 0.005, period: 5, resonance: 0.3, mix: 0.35, keepBelow: 220 },
  ],
  drivenOrgan: (): EffectSettings[] => [
    { kind: "drive", drive: 2.2, speaker: 4200, level: 0.7 },
    { kind: "chorus", delay: 0.008, depth: 0.0012, rate: 0.8, mix: 0.45 },
    { kind: "room", seconds: 1.8, before: 0.028, mix: 0.3 },
  ],
  distantStrings: (): EffectSettings[] => [{ kind: "room", seconds: 3, before: 0.028, mix: 0.75 }],
} as const;
