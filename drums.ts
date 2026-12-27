/**
 * drums.ts — a General MIDI drum hit (channel 10 / index 9).
 *
 * The instruments themselves are in drumKit.ts, built on the struck-object
 * physics of drumModes.ts. This file maps the GM drum map onto them (36 kick,
 * 38 snare, 42 hat…), sets their levels, keeps finished strikes for reuse, and
 * says which hit silences which.
 */
import { decibels, perceivedLevel, samplesIn, withSeed } from "./drumModes.ts";
import {
  bassDrum, chinaCymbal, cowbell, crashCymbal, cuica, handClap, handDrum, hiHat, pedalHiHat, rattle, rideBell,
  rideCymbal, scraper, shaker, sideStick, smallObject, snareDrum, splashCymbal, tambourine, tom, triangle, vibraslap, whistle,
} from "./drumKit.ts";

/** Perceived level at full velocity (dB, see perceivedLevel), and how to strike it at a force of 0..1. */
type Drum = [level: number, strike: (force: number) => Float32Array];

const tomTom = (fundamental: number): Drum => [-17.5, (force) => tom(fundamental, 0.2 - 0.0005 * fundamental, force)];

const DRUMS: Record<number, Drum> = {
  35: [-22.8, (force) => bassDrum(force, { fundamental: 52, start: 170, length: 0.18, click: 0.35 })], // Acoustic Bass Drum
  36: [-22.9, (force) => bassDrum(force)], // Bass Drum 1
  37: [-22.7, sideStick],
  38: [-22, (force) => snareDrum(force)], // Acoustic Snare
  39: [-20.2, handClap],
  40: [-23, (force) => snareDrum(force, { pitch: 225, wireLength: 0.1, wireBrightness: 6000 })], // Electric Snare
  41: tomTom(76), // Low Floor Tom
  42: [-36, (force) => hiHat(0, force)], // Closed Hi-Hat
  43: tomTom(90), // High Floor Tom
  44: [-35.8, pedalHiHat],
  45: tomTom(108), // Low Tom
  46: [-31.5, (force) => hiHat(0.85, force)], // Open Hi-Hat
  47: tomTom(128), // Low-Mid Tom
  48: tomTom(150), // Hi-Mid Tom
  49: [-22.3, crashCymbal],
  50: tomTom(175), // High Tom
  51: [-30.4, rideCymbal],
  52: [-23.7, chinaCymbal],
  53: [-30.6, rideBell],
  54: [-27, tambourine],
  55: [-25.2, splashCymbal],
  56: [-24, cowbell],
  57: [-22.6, crashCymbal],
  58: [-19.8, vibraslap],
  59: [-30.7, rideCymbal],
  60: [-25.7, () => handDrum(912, 0.02)], // Hi Bongo
  61: [-24.4, () => handDrum(608, 0.03)], // Low Bongo
  62: [-28.4, () => handDrum(850, 0.016)], // Mute Hi Conga
  63: [-23.1, () => handDrum(294, 0.09)], // Open Hi Conga
  64: [-21.4, () => handDrum(208, 0.1)], // Low Conga
  65: [-21.9, () => handDrum(273, 0.1, true)], // High Timbale
  66: [-20.5, () => handDrum(203, 0.11, true)], // Low Timbale
  67: [-26.1, () => smallObject(0.5, [[1505, 0, 0.09], [3386, -10, 0.07], [5589, -3, 0.05], [7712, -12, 0.035], [9674, -11, 0.03]], { blow: -12, blowTilt: 3 })], // High Agogo
  68: [-26.2, () => smallObject(0.6, [[1003, 0, 0.12], [2257, -10, 0.09], [3725, -3, 0.07], [5141, -8, 0.05], [7441, -11, 0.035]], { blow: -12, blowTilt: 3 })], // Low Agogo
  69: [-21.7, () => rattle(0.12, [[5500, 1.6, 0.8], [9700, 1.4, 1]], 0.002, 0.05, 420, 1.1)], // Cabasa
  70: [-25, () => rattle(0.1, [[6700, 1.8, 0.8], [8900, 1.5, 1]], 0.008, 0.028, 200, 1.2)], // Maracas
  71: [-22, () => whistle(0.17)], // Short Whistle
  72: [-19, () => whistle(0.36)], // Long Whistle
  73: [-23.3, () => scraper(0.07, 9)], // Short Guiro
  74: [-25.7, () => scraper(0.3, 26)], // Long Guiro
  75: [-22.1, () => smallObject(0.12, [[2152, 0, 0.012], [2425, -14, 0.01], [5900, -20, 0.005]], { blow: -22 })], // Claves
  76: [-24.4, () => smallObject(0.16, [[753, 0, 0.014], [1487, -10, 0.01], [1636, -6, 0.01], [2935, -13, 0.007], [4148, -12, 0.005]], { blow: -14 })], // Hi Wood Block
  77: [-24, () => smallObject(0.18, [[559, 0, 0.016], [1117, -10, 0.012], [1229, -6, 0.012], [2204, -13, 0.008], [3115, -11, 0.006]], { blow: -14 })], // Low Wood Block
  78: [-20, () => cuica(0.22, 480, 610)], // Mute Cuica
  79: [-18, () => cuica(0.38, 262, 340)], // Open Cuica
  80: [-24.6, () => triangle(0.045)], // Mute Triangle
  81: [-21, () => triangle(0.42)], // Open Triangle
  82: [-25, shaker], // GM2
};
/** Anything outside the map: a quiet tap, so that the part is still heard. */
const UNKNOWN_DRUM: Drum = [-30, sideStick];

/** Trim of the whole kit (dB), so that it sits in a song where the previous one did. */
const KIT_LEVEL = 1.5;

/** A single strike. Computing one takes milliseconds; `renderDrum` keeps and reuses them. */
export function strikeDrum(note: number, velocity: number, seed?: number): Float32Array {
  const [level, strike] = DRUMS[note] ?? UNKNOWN_DRUM;
  const samples = withSeed(seed, () => strike(velocity / 127));
  return scaled(samples, decibels(level + KIT_LEVEL - perceivedLevel(samples)) * loudness(velocity));
}

const loudness = (velocity: number): number => (velocity / 127) ** 1.2;
const scaled = (samples: Float32Array, gain: number): Float32Array => samples.map((sample) => sample * gain);

// ---- finished strikes, kept for reuse ----

/** Strikes are computed at these velocities; a hit takes the timbre of the nearest and its own volume. */
const STRUCK_VELOCITIES = [40, 70, 95, 118];
/** Different strikes per drum and velocity: enough that a repeated hat is not a copy of itself. */
const STRIKES_KEPT = 3;

interface KeptStrikes {
  velocity: number;
  strikes: Float32Array[];
  wanted: number; // how many different strikes to compute before reusing them
  next: number;
}
const kept = new Map<string, KeptStrikes>();

const struckVelocity = (velocity: number): number =>
  STRUCK_VELOCITIES.reduce((best, candidate) => (Math.abs(candidate - velocity) < Math.abs(best - velocity) ? candidate : best));
const keyOf = (note: number, velocity: number): string => `${note}:${struckVelocity(velocity)}`;

function keptStrikes(note: number, velocity: number): KeptStrikes {
  const key = keyOf(note, velocity);
  let entry = kept.get(key);
  if (!entry) {
    entry = { velocity: struckVelocity(velocity), strikes: [], wanted: STRIKES_KEPT, next: 0 };
    kept.set(key, entry);
  }
  return entry;
}

/**
 * Compute the strikes `hits` will need, and forget the others. Without this each
 * drum is computed when it is first hit, too slow for a live audio block.
 */
export function prepareDrums(hits: { pitch: number; velocity: number }[]): void {
  const needed = new Map<string, number>();
  for (const hit of hits) {
    const key = keyOf(hit.pitch, hit.velocity);
    needed.set(key, (needed.get(key) ?? 0) + 1);
  }
  for (const key of kept.keys()) if (!needed.has(key)) kept.delete(key);
  for (const hit of hits) {
    const entry = keptStrikes(hit.pitch, hit.velocity);
    entry.wanted = Math.min(STRIKES_KEPT, needed.get(keyOf(hit.pitch, hit.velocity))!);
    entry.next = 0;
    while (entry.strikes.length < entry.wanted) entry.strikes.push(strikeDrum(hit.pitch, entry.velocity));
  }
}

/**
 * Render a GM drum note. Returns the hit (its own length/decay — the MIDI note
 * duration is ignored, as a drum rings for as long as it physically rings).
 * `silencedAfter` seconds (see drumSilences), it is damped by hand or pedal.
 */
export function renderDrum(note: number, velocity: number, silencedAfter = Infinity): Float32Array {
  const entry = keptStrikes(note, velocity);
  if (entry.strikes.length <= entry.next) entry.strikes.push(strikeDrum(note, entry.velocity));
  const strike = entry.strikes[entry.next];
  entry.next = (entry.next + 1) % Math.max(entry.wanted, entry.strikes.length);
  const gain = loudness(velocity) / loudness(entry.velocity);
  const start = silencedAfter * SAMPLES_PER_SECOND;
  if (start >= strike.length) return scaled(strike, gain);

  const output = scaled(strike.subarray(0, Math.floor(start) + samplesIn(0.05)), gain);
  const from = Math.floor(start);
  for (let index = from; index < output.length; index++) {
    output[index] *= Math.exp(-(index - from) / DAMPING_SAMPLES) * Math.min(1, (output.length - index) / 200);
  }
  return output;
}
const SAMPLES_PER_SECOND = samplesIn(1);
const DAMPING_SAMPLES = 0.0068 * SAMPLES_PER_SECOND; // the pedal closes in about ten milliseconds

// ---- one hit silencing another ----

/** A ringing drum is silenced by these: the open hi-hat by any other hi-hat, and so on. */
const SILENCED_BY: Record<number, number[]> = {
  46: [42, 44, 46], // hi-hat
  72: [71, 72], // whistle
  74: [73, 74], // guiro
  79: [78, 79], // cuica
  81: [80, 81], // triangle
};

/** For each hit that a later one silences: after how many seconds. Tracks share one kit. */
export function drumSilences<Hit extends { start: number; pitch: number }>(hits: Hit[]): Map<Hit, number> {
  const silences = new Map<Hit, number>();
  const ringing = new Map<number, Hit[]>();
  for (const hit of [...hits].sort((left, right) => left.start - right.start)) {
    for (const [pitch, silencers] of Object.entries(SILENCED_BY)) {
      if (!silencers.includes(hit.pitch)) continue;
      const earlier = ringing.get(Number(pitch)) ?? [];
      // hits written at the same instant sound together
      for (const other of earlier) if (other.start < hit.start) silences.set(other, hit.start - other.start);
      ringing.set(Number(pitch), earlier.filter((other) => other.start === hit.start));
    }
    if (hit.pitch in SILENCED_BY) ringing.set(hit.pitch, [...(ringing.get(hit.pitch) ?? []), hit]);
  }
  return silences;
}
