/**
 * pluckedPartials.ts — plucked electric strings, computed partial by partial.
 *
 * A string loop (strings.ts) gives every partial the same story. On real basses and guitars each partial has
 * its own level, falls in two stages, and beats slowly because the string swings in two directions. Here every
 * partial is one oscillator whose loudness follows a small table (stringTables.ts): level, fall after 200 ms,
 * fall after 800 ms, beating. The pick or finger is one short push heard through a few bands.
 *
 * The tables hold measured numbers, not sound: about 26 partials for some eight pitches per instrument.
 */
import { STRING_TABLES } from "./stringTables.ts";

export interface PitchRow {
  pitch: number; // MIDI pitch the row was measured at
  stiffness: number; // B: partial n sits at n·f·√(1 + B·n²)
  level: number[]; // dB, one value per anchor in ANCHORS
  fall200: number[]; // dB lost 200 ms after the pluck
  fall800: number[]; // dB lost 800 ms after the pluck
  beat: number[]; // dB of slow beating
}
export interface StringTable {
  rows: PitchRow[];
  contact: number[][]; // [band][slice] dB: the pick or finger tick, against the loudness of the note
}
/** Partials that have their own value; those in between are interpolated. */
export const ANCHORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 23, 26, 30, 35, 41, 48, 56, 66, 78];
/** Edges (Hz) of the contact noise bands, and edges (ms) of its time slices. */
export const CONTACT_BANDS = [60, 120, 250, 500, 1000, 2000, 3500, 6000, 10000, 16000];
export const CONTACT_SLICES = [0, 3, 8, 20, 50, 120];

export interface PluckedNote {
  start: number; dur: number; pitch: number; velocity: number;
  /** The finger slides along the string without a new pluck: [seconds after the start, semitones from `pitch`], in order. */
  glide?: [number, number][];
  /** The loudness follows the hand: [seconds after the start, dB], in order, on top of the natural fall. */
  swell?: [number, number][];
  /**
   * How this one pluck colours its partials over time: for partial 1, 2, 3 and so on, [seconds after the start, dB]
   * on top of the table. Two plucks of a real string never have the same colour.
   */
  colour?: [number, number][][];
}
export interface PluckedOptions {
  table: keyof typeof STRING_TABLES;
  release?: number; // seconds for 60 dB once the hand stops the string
  brightness?: number; // dB per octave added above 400 Hz
  contact?: number; // dB added to the pick or finger noise; -10 by default, 0 for the full tick of the measured string
  attack?: number; // seconds the string takes to speak: 0.004 by default, 0 for a hard pick (its first sample is a step), up to 0.01 for a finger
  ring?: number; // 1 = as measured; 0.5 = falls twice as fast
  /**
   * dB of a hard pick's edge, against the note at 2.5 kHz: it wakes the high partials of the string itself, which die within
   * a tenth of a second. Tuned to the note, so it is heard as a pick; a burst of noise there is heard as a small drum. Off by default.
   */
  edge?: number;
  /** 1 = two plucks differ as on a real instrument; 0 = always the same, without beating. A note with its own `colour` already says how it differs: 0 by default for it. */
  variation?: number;
  highest?: number; // Hz: partials above are left out, to save time in a game (9500)
  seed?: number;
}

const TAU = 2 * Math.PI, BLOCK = 64;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The row for a pitch, interpolated between the two measured pitches around it. */
export function rowAt(table: StringTable, pitch: number): PitchRow {
  const rows = table.rows, last = rows.length - 1;
  let i = 0; while (i < last - 1 && rows[i + 1].pitch < pitch) i++;
  const a = rows[i], b = rows[Math.min(i + 1, last)], t = a === b ? 0 : Math.min(1, Math.max(0, (pitch - a.pitch) / (b.pitch - a.pitch)));
  const between = (x: number[], y: number[]): number[] => x.map((v, k) => mix(v, y[k], t));
  return { pitch, stiffness: mix(a.stiffness, b.stiffness, t), level: between(a.level, b.level), fall200: between(a.fall200, b.fall200), fall800: between(a.fall800, b.fall800), beat: between(a.beat, b.beat) };
}

/** Value of partial n in a list given at the anchors. */
export function atPartial(list: number[], n: number): number {
  let i = 0; while (i < ANCHORS.length - 2 && ANCHORS[i + 1] <= n) i++;
  const t = (n - ANCHORS[i]) / (ANCHORS[i + 1] - ANCHORS[i]);
  return mix(list[i], list[i + 1], Math.min(1, t));
}

/** Two falls added together, a fast one and a slow one, that pass through the two measured points. */
export function twoStageFall(fall200: number, fall800: number): { fast: number; slow: number; share: number } {
  const e200 = Math.min(-0.15, fall200), e800 = Math.min(e200 - 0.3, fall800), slow = Math.min(-0.4, (e800 - e200) / 0.6) / 8.686;
  const share = 10 ** ((e200 - slow * 8.686 * 0.2) / 20); // what the slow part must be at the start
  if (share >= 0.98) return { fast: slow * 1.0001, slow, share: 1 };
  return { fast: Math.min(slow * 3, -14, Math.log(0.25 * 10 ** (e200 / 20)) / 0.2), slow, share }; // at 200 ms the fast part must be gone
}

/** Value at time t of a list of [time, value] points; flat before the first and after the last. */
export function follow(points: [number, number][], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (t < points[i][0]) { const [a, u] = points[i - 1], [b, v] = points[i]; return mix(u, v, (t - a) / (b - a)); }
  return points[points.length - 1][1];
}

/** Adds the notes to a new buffer of `seconds`. */
export function playPlucked(notes: PluckedNote[], seconds: number, options: PluckedOptions, sampleRate = 44100): Float32Array {
  const out = new Float32Array(Math.floor(seconds * sampleRate)), table = STRING_TABLES[options.table];
  let state = 977 + 31 * (options.seed ?? 1);
  const random = (): number => (state = (Math.imul(state, 1664525) + 1013904223) | 0) / 2147483648;
  for (const note of notes) pluck(out, note, table, options, random, sampleRate);
  return out;
}

function pluck(out: Float32Array, note: PluckedNote, table: StringTable, options: PluckedOptions, random: () => number, sampleRate: number): void {
  const row = rowAt(table, note.pitch), frequency = 440 * 2 ** ((note.pitch - 69) / 12), from = Math.round(note.start * sampleRate);
  const held = Math.round(note.dur * sampleRate), release = options.release ?? 0.11, end = Math.min(out.length, from + held + Math.round(1.2 * release * sampleRate));
  if (from >= out.length || end <= from) return;
  const force = note.velocity / 100, loud = force ** 1.4 * 0.2, ring = options.ring ?? 1, variation = options.variation ?? (note.colour ? 0 : 1), detune = 1 + 0.0009 * variation * random();
  const highest = Math.min(options.highest ?? 9500, 0.42 * sampleRate), length = end - from;
  const count = Math.min(ANCHORS[ANCHORS.length - 1], 200), blocks = Math.ceil(length / BLOCK), middle = (k: number): number => ((k + 0.5) * BLOCK) / sampleRate;
  const attack = options.attack ?? 0.004;
  const { glide, swell } = note, bends = glide?.length ? Float64Array.from({ length: blocks }, (_, k) => 2 ** (follow(glide, middle(k)) / 12)) : undefined;
  const swells = swell?.length ? Float64Array.from({ length: blocks }, (_, k) => 10 ** (follow(swell, middle(k)) / 20)) : undefined;
  for (let n = 1; n <= count; n++) {
    const f = n * frequency * detune * Math.sqrt(1 + row.stiffness * n * n); if (f > highest) break;
    const octaves = Math.max(0, Math.log2(f / 400));
    // a stronger pluck is brighter; two plucks are never quite the same up high
    const level = atPartial(row.level, n) + octaves * ((options.brightness ?? 0) + 5 * (force - 1)) + random() * variation * Math.min(2.5, 0.3 * n);
    if (level < -62) continue; // too soft to be heard under the others
    const { fast, slow, share } = twoStageFall(atPartial(row.fall200, n) / ring, atPartial(row.fall800, n) / ring);
    const beatDepth = variation * Math.min(0.6, atPartial(row.beat, n) / 6), beatSpeed = TAU * (0.5 + 1.1 * (random() + 1) + 0.03 * n), beatPhase = Math.PI * random();
    const w = (TAU * f) / sampleRate, peak = loud * 10 ** (level / 20);
    // sign of the partial where the string is picked and where the pickup listens
    let cosine = Math.cos(w), sine = Math.sin(w), bend = 1;
    let re = Math.sin(n * 0.53) * Math.sin(n * 0.71) < 0 ? -1 : 1, im = 0;
    const damp = -6.91 / (release * (0.45 + 0.55 / (1 + octaves))); // the hand stops high partials first
    const rise = 0.0002 + 0.2 / f; // the string leaves the pick at once: every partial starts within a fraction of its period
    const own = note.colour?.[n - 1];
    let gain = 0;
    for (let k = 0; k < length; k += BLOCK) {
      const stop = Math.min(length, k + BLOCK), t = stop / sampleRate, late = Math.max(0, stop - held) / sampleRate;
      let next = peak * ((1 - share) * Math.exp(fast * t) + share * Math.exp(slow * t)) * (1 + beatDepth * Math.cos(beatSpeed * t + beatPhase)) / (1 + beatDepth * Math.cos(beatPhase));
      next *= 1 - Math.exp(-t / rise); if (attack > 0 && t < attack) next *= 0.5 - 0.5 * Math.cos((Math.PI * t) / attack); if (late > 0) next *= Math.exp(damp * late);
      if (swells) next *= swells[k / BLOCK]; if (own?.length) next *= 10 ** (follow(own, middle(k / BLOCK)) / 20);
      if (bends && bends[k / BLOCK] !== bend) { bend = bends[k / BLOCK]; const turned = Math.min(w * bend, 3); cosine = Math.cos(turned); sine = Math.sin(turned); }
      const step = (next - gain) / BLOCK;
      for (let i = from + k, last = from + stop; i < last; i++) { gain += step; out[i] += gain * im; const r = re * cosine - im * sine; im = im * cosine + re * sine; re = r; }
      gain = next; if (k > 2048 && next < 2e-5 && !swells && !own?.length) break; // 80 dB under the note
    }
  }
  if (options.edge !== undefined) pickEdge(out, from, end, frequency * detune, row.stiffness, highest, loud * (swells?.[0] ?? 1) * 10 ** (options.edge / 20), sampleRate);
  contactClick(out, from, table.contact, loud * (swells?.[0] ?? 1) * 0.5 * 10 ** ((options.contact ?? -10) / 20) * force ** 1.1, random, sampleRate);
}

/** The hard edge of a pick wakes the string's own partials above 2.2 kHz: 9 dB less per octave, and each falls faster than the one below. Nothing is random. */
function pickEdge(out: Float32Array, from: number, end: number, frequency: number, stiffness: number, highest: number, loud: number, sampleRate: number): void {
  const length = Math.min(end - from, Math.round(0.2 * sampleRate)), rise = 22, fade = 600;
  for (let n = Math.ceil(2200 / frequency); ; n++) {
    const f = n * frequency * Math.sqrt(1 + stiffness * n * n); if (f > highest) break;
    const octaves = Math.log2(f / 2500), w = (TAU * f) / sampleRate, cosine = Math.cos(w), sine = Math.sin(w);
    const fall = Math.exp(-(100 + 60 * Math.max(0, octaves)) / 8.686 / sampleRate);
    let gain = loud * 10 ** ((-9 * octaves) / 20) * Math.sqrt(frequency / 1000), re = 1, im = 0;
    // each partial starts within a millisecond, at a fixed place: together on the same sample they would click
    for (let i = Math.round(0.001 * sampleRate * ((n * 0.618034) % 1)), k = 0; i < length; i++, k++) {
      out[from + i] += gain * im * Math.min(1, k / rise) * Math.min(1, (length - i) / fade);
      const r = re * cosine - im * sine; im = im * cosine + re * sine; re = r; gain *= fall;
    }
  }
}

/**
 * The pick or finger leaving the string: one push, not a burst of noise. All bands answer the same push together, so
 * the ear hears a tick that belongs to the note; noise spread over some tens of milliseconds sounds like a small snare drum.
 * The second and third slices are weaker pushes (the pick scraping off), never a tail.
 */
function contactClick(out: Float32Array, from: number, contact: number[][], loud: number, random: () => number, sampleRate: number): void {
  const length = Math.min(out.length - from, Math.round(0.03 * sampleRate));
  const pushes = [0, 1, 2].map((slice) => ({
    at: Math.round(((slice ? CONTACT_SLICES[slice] + 1 + 1.5 * (random() + 1) : 0) * sampleRate) / 1000), sign: slice && random() < 0 ? -1 : 1,
    size: Math.sqrt(((CONTACT_SLICES[slice + 1] - CONTACT_SLICES[slice]) * sampleRate) / 1000 / 3),
  }));
  contact.forEach((slices, band) => {
    if (Math.max(...slices.slice(0, 3)) < -58) return;
    const low = CONTACT_BANDS[band], high = CONTACT_BANDS[band + 1], center = Math.sqrt(low * high), w = (TAU * center) / sampleRate, q = center / (high - low);
    const alpha = Math.sin(w) / (2 * q), b = alpha / (1 + alpha), a1 = (-2 * Math.cos(w)) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha);
    const norm = Math.sqrt(3) / Math.sqrt((Math.PI * (high - low)) / sampleRate); // brings the filtered push back to the level of the table
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let k = 0; k < length; k++) {
      let x = 0; for (let slice = 0; slice < 3; slice++) if (pushes[slice].at === k && slices[slice] > -70) x += pushes[slice].sign * pushes[slice].size * 10 ** (slices[slice] / 20);
      const y = b * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; const z = b * (y - y2) - a1 * z1 - a2 * z2; y2 = y1; y1 = y; z2 = z1; z1 = z; // twice, so that a band stays in its place
      out[from + k] += loud * norm * z * Math.min(1, (length - k) / 400);
    }
  });
}
