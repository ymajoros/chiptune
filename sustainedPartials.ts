/**
 * sustainedPartials.ts — bowed sections and single winds, from measured partials.
 *
 * Every player reads a short wave whose partials have the measured levels (sustainTables.ts). The partials are
 * split in three groups, low, middle and high, because on a real instrument the high ones arrive later and
 * shake more. Each player has its own pitch wander, vibrato, entry time and seat from left to right: that is
 * what makes a section, not a fixed detune. Bow or breath noise lies between the partials.
 *
 * Cost: three table reads per player and per sample, whatever the number of partials.
 */
import { SUSTAIN_TABLES } from "./sustainTables.ts";

export interface SustainRow {
  pitch: number;
  level: number[]; // dB, one value per anchor in SUSTAIN_ANCHORS
  rise: [number, number, number]; // seconds to reach half the level: low, middle and high partials
  noise: number[]; // dB around NOISE_CENTERS, against the note
}
export interface SustainTable { rows: SustainRow[] }
export const SUSTAIN_ANCHORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 23, 26, 30, 35, 41, 48, 56];
export const NOISE_CENTERS = [350, 900, 2200, 5500];
/** First partial of the middle and high groups. */
const GROUPS = [1, 5, 13, 999];

export interface SustainedNote { start: number; dur: number; pitch: number; velocity: number }
export interface SustainedOptions {
  table: keyof typeof SUSTAIN_TABLES;
  players?: number; // 1 = a soloist
  spread?: number; // 0..1: how wide the players sit
  vibrato?: number; // cents, each way
  wander?: number; // cents of slow drift
  scatter?: number; // seconds between the first and the last player to enter
  attack?: number; // multiplies the measured rise
  release?: number; // seconds
  brightness?: number; // dB per octave above 800 Hz
  noise?: number; // dB added to the bow or breath noise
  variation?: number; // 0 = no random level (used to fit the tables)
  seed?: number;
}

const SIZE = 2048, MASK = SIZE - 1, BLOCK = 64, TAU = 2 * Math.PI;

function rowAt(table: SustainTable, pitch: number): SustainRow {
  const rows = table.rows, last = rows.length - 1; let i = 0; while (i < last - 1 && rows[i + 1].pitch < pitch) i++;
  const a = rows[i], b = rows[Math.min(i + 1, last)], t = a === b ? 0 : Math.min(1, Math.max(0, (pitch - a.pitch) / (b.pitch - a.pitch)));
  const between = (x: number[], y: number[]): number[] => x.map((v, k) => v + (y[k] - v) * t);
  return { pitch, level: between(a.level, b.level), rise: between(a.rise, b.rise) as [number, number, number], noise: between(a.noise, b.noise) };
}
function atPartial(list: number[], n: number): number {
  let i = 0; while (i < SUSTAIN_ANCHORS.length - 2 && SUSTAIN_ANCHORS[i + 1] <= n) i++;
  const t = Math.min(1, (n - SUSTAIN_ANCHORS[i]) / (SUSTAIN_ANCHORS[i + 1] - SUSTAIN_ANCHORS[i])); return list[i] + (list[i + 1] - list[i]) * t;
}

/** The three waves of a pitch, with a power of 1 for the three together. `turn` changes the phases, not the timbre. */
export function partialWaves(row: SustainRow, frequency: number, brightness: number, turn: number): Float32Array[] {
  const waves = [new Float32Array(SIZE), new Float32Array(SIZE), new Float32Array(SIZE)]; let power = 0, seed = 4242 + 977 * turn;
  for (let n = 1; n <= 160 && n * frequency < 15000; n++) {
    const f = n * frequency, beyond = Math.max(0, n / SUSTAIN_ANCHORS[SUSTAIN_ANCHORS.length - 1] - 1);
    const level = 10 ** ((atPartial(row.level, Math.min(n, 56)) + brightness * Math.max(0, Math.log2(f / 800)) - 30 * beyond) / 20); if (level < 1e-4) continue;
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0; power += (level * level) / 2;
    const wave = waves[n >= GROUPS[2] ? 2 : n >= GROUPS[1] ? 1 : 0], w = (TAU * n) / SIZE, phase = turn < 0 ? 0 : Math.PI * (seed / 2147483648);
    for (let i = 0; i < SIZE; i++) wave[i] += level * Math.sin(w * i + phase);
  }
  const g = 1 / Math.sqrt(power); for (const wave of waves) for (let i = 0; i < SIZE; i++) wave[i] *= g;
  return waves;
}

/** Adds the notes to a new stereo buffer of `seconds`. */
export function playSustained(notes: SustainedNote[], seconds: number, options: SustainedOptions, sampleRate = 44100): [Float32Array, Float32Array] {
  const N = Math.floor(seconds * sampleRate), left = new Float32Array(N), right = new Float32Array(N), table = SUSTAIN_TABLES[options.table];
  const players = options.players ?? 1, solo = players === 1, spread = options.spread ?? 0.7, vibrato = options.vibrato ?? 8, wander = options.wander ?? 5, release = options.release ?? 0.2, variation = options.variation ?? 1;
  let state = 311 + 53 * (options.seed ?? 1); const random = (): number => (state = (Math.imul(state, 1664525) + 1013904223) | 0) / 2147483648;
  const known = new Map<string, Float32Array[]>();
  for (const note of notes) {
    const frequency = 440 * 2 ** ((note.pitch - 69) / 12), row = rowAt(table, note.pitch), force = note.velocity / 100, loud = (0.12 * force ** 1.3) / Math.sqrt(players);
    const from = Math.round(note.start * sampleRate), held = Math.round(note.dur * sampleRate), length = Math.min(N - from, held + Math.round(release * 1.6 * sampleRate)); if (length <= 0) continue;
    const bright = (options.brightness ?? 0) + 3 * (force - 1);
    for (let p = 0; p < players; p++) {
      const turn = p % 3, key = `${note.pitch} ${turn} ${Math.round(bright * 4)}`; let waves = known.get(key); if (!waves) known.set(key, (waves = partialWaves(row, frequency, bright, turn)));
      const seat = solo ? 0 : spread * ((2 * p) / (players - 1) - 1), a = Math.cos(((seat + 1) * Math.PI) / 4) * Math.SQRT2, b = Math.sin(((seat + 1) * Math.PI) / 4) * Math.SQRT2;
      const late = Math.round((solo ? 0 : (options.scatter ?? 0.03) * 0.5 * (random() + 1)) * sampleRate), speed = 5.6 + 0.6 * random(), start = Math.PI * random(), own = variation * wander * 0.7 * random();
      const rise = row.rise.map((r) => ((options.attack ?? 1) * Math.max(0.006, r) * (1 + 0.25 * variation * random())) / 0.69), shake = solo ? [0.09, 0.22, 0.4] : [0.03, 0.07, 0.16].map((s) => s * variation);
      let phase = SIZE * 0.5 * (random() + 1), drift = 0, aim = 0, g0 = 0, g1 = 0, g2 = 0; const sway = [0, 0, 0], goal = [0, 0, 0];
      for (let k = late; k < length; k += BLOCK) {
        const t = (k - late) / sampleRate, out = k > held ? Math.exp((-3.4 * (k - held)) / sampleRate / release) : 1;
        if (((k - late) & 4095) === 0) { aim = variation * wander * 0.7 * random(); for (let q = 0; q < 3; q++) goal[q] = random(); }
        drift += 0.02 * (aim - drift); for (let q = 0; q < 3; q++) sway[q] += 0.03 * (goal[q] - sway[q]);
        const scoop = -14 * variation * Math.exp(-t / 0.035); // the pitch settles from below
        const cents = own + drift + scoop + vibrato * Math.min(1, Math.max(0, (t - 0.12) / 0.35)) * Math.sin(TAU * speed * t + start), step = (SIZE * frequency * 2 ** (cents / 1200)) / sampleRate;
        const gain = (q: number): number => loud * out * (1 - Math.exp(-(t + BLOCK / sampleRate) / rise[q])) * (1 + shake[q] * 2 * sway[q]);
        const n0 = gain(0), n1 = gain(1), n2 = gain(2), d0 = (n0 - g0) / BLOCK, d1 = (n1 - g1) / BLOCK, d2 = (n2 - g2) / BLOCK, last = Math.min(length, k + BLOCK), [w0, w1, w2] = waves;
        for (let i = k; i < last; i++) {
          g0 += d0; g1 += d1; g2 += d2; const c = Math.floor(phase), f = phase - c, x = c & MASK, y = (c + 1) & MASK, r = 1 - f;
          const v = g0 * (w0[x] * r + w0[y] * f) + g1 * (w1[x] * r + w1[y] * f) + g2 * (w2[x] * r + w2[y] * f);
          left[from + i] += a * v; right[from + i] += b * v; phase += step;
        }
        if (phase > 1e6) phase %= SIZE;
      }
    }
    addNoise(left, right, from, length, held, row, 0.12 * force ** 1.3 * 10 ** ((options.noise ?? 0) / 20), release, solo ? 0 : spread, (options.attack ?? 1) * row.rise[1], random, sampleRate);
  }
  return [left, right];
}

/** Bow or breath: four bands of noise, wider on a section than on a soloist. */
function addNoise(left: Float32Array, right: Float32Array, from: number, length: number, held: number, row: SustainRow, loud: number, release: number, spread: number, rise: number, random: () => number, sampleRate: number): void {
  NOISE_CENTERS.forEach((center, band) => {
    if (row.noise[band] < -70) return;
    const w = (TAU * center) / sampleRate, alpha = Math.sin(w) / 1.7, b = alpha / (1 + alpha), a1 = (-2 * Math.cos(w)) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha), g = loud * 10 ** (row.noise[band] / 20) * Math.sqrt(3 / (2 * b)); // power of 1 once filtered
    const s = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < length; k++) {
      const e = g * Math.min(1, k / sampleRate / (0.004 + rise)) * (k > held ? Math.exp((-3.4 * (k - held)) / sampleRate / release) : 1), m = random(), d = spread * random(), u = m + d, v = m - d;
      const y = b * (u - s[1]) - a1 * s[2] - a2 * s[3], z = b * (v - s[5]) - a1 * s[6] - a2 * s[7];
      s[1] = s[0]; s[0] = u; s[3] = s[2]; s[2] = y; s[5] = s[4]; s[4] = v; s[7] = s[6]; s[6] = z; left[from + k] += e * y; right[from + k] += e * z;
    }
  });
}
