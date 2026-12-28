/**
 * strings.ts — plucked strings in three quality levels.
 *
 *   light   the noise-seeded Karplus-Strong of synth.ts, unchanged (this file is not used)
 *   medium  a shaped pluck instead of noise, string loss and stiffness laws, and the instrument's
 *           body folded into the pluck ("commuted synthesis"): one string loop, no body filter
 *   rich    medium + the string's second direction of vibration + the open strings that answer
 *
 * The body is the trick that pays for the rest. A string and a body are both linear, so filtering
 * the string by the body equals plucking the string with "the body's answer to a pluck". That answer
 * is short, the same for every note, and kept: ten resonators per sample become one table read during
 * the first tenth of a second.
 *
 * All values below are round numbers chosen by hand from textbook orders of magnitude.
 */

export type StringQuality = 0 | 1 | 2; // light, medium, rich
export const STRING_QUALITIES = ["light", "medium", "rich"] as const;

/** One resonance of the instrument's body: frequency (Hz), sharpness, level against the direct sound. */
export type BodyMode = [f: number, q: number, g: number];

export interface PluckConfig {
  point: number; // where the string is plucked, as a fraction of its length from the bridge
  finger: number; // Hz: a soft fingertip rounds the pluck below this, a hard pick well above
  ring: number; // seconds for the fundamental to fall 60 dB, at middle C
  ringTilt: number; // how the ring changes per octave: -0.5 = 0.7 times shorter each octave up
  sizzle: number; // seconds for what lies around 3 kHz to fall 60 dB
  stiff: number; // inharmonicity B at middle C: partial n sits at n·f·√(1 + B·n²)
  touch: number; // 0..1 contact noise of the finger or pick
  pickup?: number; // 0..1: a magnetic pickup hears how fast the string moves, not where it is, so high partials stay strong
  body: BodyMode[];
  direct: number; // level of the string heard without the body
  second?: { cents: number; level: number; ring: number }; // rich: the other direction of vibration
  open?: number[]; // rich: MIDI pitches of the open strings
  answer?: number; // rich: how loud they answer
  level: number; // brings it to the loudness of the light version
  damp: number; // seconds for 60 dB once the hand stops the string
}

const GUITAR_BODY: BodyMode[] = [[100, 12, 1.1], [200, 16, 1.5], [245, 18, 0.7], [390, 18, 0.7], [560, 16, 0.4], [820, 14, 0.35], [1150, 12, 0.3], [1900, 6, 0.25], [2900, 5, 0.2]];
const SKIN_BODY: BodyMode[] = [[290, 5, 0.9], [520, 6, 1.0], [780, 6, 0.9], [1150, 6, 0.8], [1700, 5, 0.7], [2600, 4, 0.5]]; // a banjo's drum skin: high, broad, loud
const FIDDLE_BODY: BodyMode[] = [[275, 12, 1.0], [450, 14, 1.0], [550, 14, 0.9], [900, 8, 0.4], [2300, 4, 0.4]];
const HARP_BODY: BodyMode[] = [[150, 8, 0.7], [220, 9, 0.7], [370, 9, 0.6], [600, 8, 0.4], [1100, 7, 0.3]];
const GUITAR_OPEN = [40, 45, 50, 55, 59, 64];

/** General MIDI programs that have a plucked version. */
export const GM_PLUCKS: Record<number, string> = { 24: "nylon", 25: "steel", 45: "pizzicato", 46: "harp", 105: "banjo" };

/** The plucked instruments, by name. */
export const PLUCKS: Record<string, PluckConfig> = {
  nylon: { point: 0.21, finger: 3400, ring: 4, ringTilt: -0.6, sizzle: 0.45, stiff: 6e-5, touch: 0.12, body: GUITAR_BODY, direct: 0.5, second: { cents: 0.9, level: 0.4, ring: 1.7 }, open: GUITAR_OPEN, answer: 0.015, level: 1, damp: 0.22 },
  steel: { point: 0.15, finger: 4200, ring: 6, ringTilt: -0.6, sizzle: 1.1, stiff: 1.2e-4, touch: 0.2, body: GUITAR_BODY, direct: 0.7, second: { cents: 1.1, level: 0.4, ring: 1.6 }, open: GUITAR_OPEN, answer: 0.015, level: 1, damp: 0.25 },
  banjo: { point: 0.11, finger: 5500, ring: 1.3, ringTilt: -0.5, sizzle: 0.4, stiff: 1e-4, touch: 0.25, body: SKIN_BODY, direct: 0.45, second: { cents: 1.4, level: 0.35, ring: 1.6 }, open: [50, 55, 59, 62, 67], answer: 0.015, level: 1, damp: 0.2 },
  pizzicato: { point: 0.2, finger: 1500, ring: 0.8, ringTilt: -0.5, sizzle: 0.15, stiff: 5e-5, touch: 0.12, body: FIDDLE_BODY, direct: 0.4, second: { cents: 1.5, level: 0.3, ring: 1.4 }, level: 1, damp: 0.15 },
  // An electric bass played with a pick, a quarter of the way along the string (full fundamental, second partial about half): no wooden body, a long ring, wire-wound brightness that dies first.
  pickedBass: { point: 0.27, finger: 2600, ring: 2.2, ringTilt: -0.55, sizzle: 0.45, stiff: 1.6e-4, touch: 0.16, body: [], direct: 1, second: { cents: 0.8, level: 0.35, ring: 1.5 }, level: 1, damp: 0.12 },
  // A clean electric guitar: a pick on thin steel strings, heard by the pickup alone, so no wooden body.
  cleanElectric: { point: 0.15, finger: 7500, ring: 4.5, ringTilt: -0.55, sizzle: 1.6, stiff: 1e-4, touch: 0.2, pickup: 0.95, body: [], direct: 1, second: { cents: 1.3, level: 0.4, ring: 1.5 }, level: 1, damp: 0.18 },
  harp: { point: 0.33, finger: 2200, ring: 5, ringTilt: -0.7, sizzle: 0.6, stiff: 5e-5, touch: 0.05, body: HARP_BODY, direct: 0.7, second: { cents: 0.7, level: 0.4, ring: 1.6 }, open: [36, 43, 48, 52, 55, 60, 64, 67], answer: 0.015, level: 1, damp: 0.6 },
};

const TAU = 2 * Math.PI;
/** Phase delay, in samples at angular frequency w, of (a + z⁻¹)/(1 + a·z⁻¹). */
const allpassDelay = (a: number, w: number): number => (Math.atan2(Math.sin(w), a + Math.cos(w)) - Math.atan2(a * Math.sin(w), 1 + a * Math.cos(w))) / w;
/** Phase delay of the loss low-pass (1 - a)/(1 - a·z⁻¹). */
const lossDelay = (a: number, w: number): number => Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w)) / w;

/** One trip round the string: gain g and low-pass a (loss), all-pass s (stiffness), delay n plus all-pass c (tuning). */
export interface StringLoop { g: number; a: number; s: number; n: number; c: number }

export function stringLoop(freq: number, sr: number, cfg: PluckConfig, ring = 1, stiff = true): StringLoop {
  const octave = Math.log2(freq / 261.63), w = (TAU * freq) / sr, period = sr / freq;
  const t1 = Math.max(0.05, cfg.ring * ring * 2 ** (cfg.ringTilt * octave)), high = Math.min(Math.max(3000, 3 * freq), 0.4 * sr);
  const t2 = Math.min(t1, (cfg.sizzle * 3000) / high);
  // The gain each trip must keep, at the fundamental and up high; then the one-pole that has that ratio.
  const g1 = 10 ** (-3 / (freq * t1)), g2 = 10 ** (-3 / (freq * t2)), r2 = Math.min((g2 / g1) ** 2, 0.999999), ch = Math.cos((TAU * high) / sr);
  const q = (1 - r2 * ch) / (1 - r2), a = Math.min(q - Math.sqrt(Math.max(0, q * q - 1)), 0.95);
  const g = Math.min(0.99999, (g1 * Math.sqrt(1 - 2 * a * Math.cos(w) + a * a)) / (1 - a));
  let s = 0;
  if (stiff && cfg.stiff > 0) { // the all-pass that brings a high partial back early enough
    const m = Math.max(2, Math.min(12, Math.floor(4000 / freq))), B = cfg.stiff * 2 ** octave, early = period * (1 / Math.sqrt(1 + B) - 1 / Math.sqrt(1 + B * m * m));
    let lo = -0.9, hi = 0; for (let k = 0; k < 18; k++) { s = (lo + hi) / 2; if (allpassDelay(s, w) - allpassDelay(s, m * w) > early) lo = s; else hi = s; }
    const room = period - 4; while (s < -0.02 && allpassDelay(s, w) > room / 2) s *= 0.8; // a short string has no room for more
  }
  const rest = Math.max(2.3, period - lossDelay(a, w) - (s ? allpassDelay(s, w) : 0)), n = Math.floor(rest - 0.3), d = rest - n;
  let c = (1 - d) / (1 + d); for (let k = 0; k < 4; k++) c += (allpassDelay(c, w) - d) * 0.5; // exact at the fundamental, not only near 0 Hz
  return { g, a, s, n, c };
}

const driveCache = new Map<string, Float32Array>();
/** The body's answer to one pluck. `hard` 0..1: a stronger pluck is brighter. Kept: two per instrument. */
export function pluckDrive(cfg: PluckConfig, name: string, hard: number, sr: number): Float32Array {
  const key = `${name} ${hard} ${sr}`, known = driveCache.get(key);
  if (known) return known;
  const n = Math.floor(0.11 * sr), x = new Float32Array(n), y = new Float32Array(n);
  const f = 1 - Math.exp((-TAU * cfg.finger * (0.8 + 0.5 * hard)) / sr), leak = Math.exp((-TAU * 90) / sr), tau = 0.0025 * sr;
  const pickup = cfg.pickup ?? 0, speed = sr / (TAU * 400); // both readings are equally loud at 400 Hz
  let l1 = 0, l2 = 0, sum = 0, seed = 12345 + Math.round(1000 * hard), noise = 0;
  for (let k = 0; k < n; k++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    noise += 0.5 * (seed / 2147483648 - noise);
    const e = k < 6 * tau ? Math.min(1, k / 20) * Math.exp(-k / tau) : 0;
    l1 += f * ((k === 0 ? 1 : 0) - l1); l2 += f * (l1 - l2); sum = leak * sum + l2; // a displaced string: partials fall as 1/n
    x[k] = (1 - pickup) * sum + pickup * l2 * speed + cfg.touch * (0.5 + hard) * 0.12 * noise * e;
  }
  for (let k = 0; k < n; k++) y[k] = cfg.direct * x[k];
  for (const [fm, qm, gm] of cfg.body) {
    const w = (TAU * fm) / sr, al = Math.sin(w) / (2 * qm), b = al / (1 + al), a1 = (-2 * Math.cos(w)) / (1 + al), a2 = (1 - al) / (1 + al);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < n; k++) { const v = b * (x[k] - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x[k]; y2 = y1; y1 = v; y[k] += 3 * gm * v; }
  }
  const from = Math.floor(0.6 * n); for (let k = from; k < n; k++) y[k] *= 0.5 + 0.5 * Math.cos((Math.PI * (k - from)) / (n - from));
  const rise = Math.floor(0.0007 * sr); for (let k = 0; k < rise; k++) y[k] *= 0.5 - 0.5 * Math.cos((Math.PI * k) / rise); // no step at the very start
  driveCache.set(key, y);
  return y;
}

/** Which open strings answer a note: those sharing a low partial with it, at most `max`, the closest first. */
export function answering(freq: number, open: number[], max = 2): { f: number; level: number }[] {
  const found: { f: number; level: number }[] = [];
  for (const p of open) {
    const f = 440 * 2 ** ((p - 69) / 12); if (Math.abs(1200 * Math.log2(freq / f)) < 60) continue; // that one is being played
    let best = 0;
    for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) { const off = Math.abs(1200 * Math.log2((i * freq) / (j * f))); if (off < 8) best = Math.max(best, (1 - off / 10) / (i * Math.sqrt(j))); }
    if (best > 0) found.push({ f, level: best });
  }
  return found.sort((x, y) => y.level - x.level).slice(0, max);
}

export interface PluckOptions { quality: StringQuality; name: string; hard?: number; release?: number; skip?: { second?: boolean; open?: boolean; stiff?: boolean; damp?: boolean } }

/**
 * Write one plucked note into `out`. `release` (samples): the hand stops the string that long before the end.
 * `hard` 0..1 picks the soft or the strong pluck.
 */
export function pluckString(out: Float32Array, freq: number, sr: number, cfg: PluckConfig, o: PluckOptions): void {
  const N = out.length, hard = o.hard ?? 0.5, drive = pluckDrive(cfg, o.name, hard, sr), D = drive.length, skip = o.skip ?? {};
  const L = stringLoop(freq, sr, cfg, 1, !skip.stiff), back = cfg.point * (1.08 - 0.16 * hard) * (sr / freq), gap = Math.floor(back), part = back - gap;
  // The pluck leaves both ways along the string: it comes back upside down from the near end. Partials with a node there vanish.
  const E = Math.min(N, D + gap + 1), pluck = new Float32Array(E); let power = 0;
  for (let k = 0; k < E; k++) { let v = k < D ? drive[k] : 0; const j = k - gap; if (j >= 0) v -= (1 - part) * (j < D ? drive[j] : 0) + part * (j > 0 && j - 1 < D ? drive[j - 1] : 0); pluck[k] = v; }
  const rich = o.quality >= 2, stop = !skip.damp && o.release ? Math.max(0, N - o.release) : N, dampG = 10 ** (-3 / (freq * cfg.damp));
  run(out, pluck, L, stop, dampG, 1);
  if (rich && cfg.second && !skip.second) run(out, pluck, stringLoop(freq * 2 ** (cfg.second.cents / 1200), sr, cfg, cfg.second.ring, !skip.stiff), stop, dampG, cfg.second.level);
  if (rich && cfg.open && !skip.open) { // the open strings hear the note through the bridge
    const heard = new Float32Array(N); heard.set(out);
    for (const { f, level } of answering(freq, cfg.open)) run(out, heard, stringLoop(f, sr, cfg, 0.8, false), stop, 10 ** (-3 / (f * cfg.damp)), 1, (cfg.answer ?? 0) * level);
  }
  // Even out the level from note to note, without erasing what the body does to it.
  const H = Math.min(N, Math.floor(0.12 * sr)); for (let k = 0; k < H; k++) power += out[k] * out[k];
  const rms = Math.sqrt(power / Math.max(1, H)), g = rms > 1e-9 ? 0.16 * (rms / 0.16) ** -0.8 / 0.16 : 0;
  for (let k = 0; k < N; k++) out[k] *= g * cfg.level;
}

/** One string, added to `out`: driven by `x`, stopped by the hand from sample `stop` on. */
function run(out: Float32Array, x: Float32Array, L: StringLoop, stop: number, dampG: number, level: number, feed = 1): void {
  const N = out.length, { a, s, n, c } = L, line = new Float32Array(n), X = Math.min(x.length, N); let g = L.g * (1 - a), i = 0, lp = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, k = 0, peak = 0, from = 0;
  while (k < N) {
    if (k >= stop) g = Math.min(L.g, dampG) * (1 - a);
    const end = Math.min(N, k + 256, k < stop ? stop : N, k < X ? X : N);
    for (; k < end; k++) {
      const v = line[i], y = s * (v - y1) + x1; x1 = v; y1 = y; // stiffness
      const t = c * (y - y2) + x2; x2 = y; y2 = t; // tuning
      lp = g * t + a * lp; // loss
      const w = k < X ? lp + feed * x[k] : lp; line[i] = w; if (++i === n) i = 0;
      out[k] += level * w; if (w > peak) peak = w; else if (-w > peak) peak = -w;
    }
    if (k - from >= n + 64) { if (peak < 1e-6 && from >= X) break; peak = 0; from = k; } // a whole turn without a sound: it has fallen silent
  }
}
