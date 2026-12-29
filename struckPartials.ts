/**
 * struckPartials.ts — drums and cymbals computed from measured strikes.
 *
 * A strike is split in two. What rings: every mode of the skin, the shell or the metal, with its own pitch, level,
 * fall and starting phase; together they also make the first push of the stick. What does not ring: noise whose
 * loudness follows a small table, band by band, from the first half millisecond on. The tables (rockKitTables.ts)
 * hold numbers read on real strikes, never sound.
 */
import { SAMPLE_RATE, bipolar, clamp, decibels, samplesIn, uniform } from "./drumModes.ts";

export interface StruckTable {
  seconds: number;
  modes: number[]; // flat: frequency (Hz), level (dB), time constant (s), phase (turns), again for each mode
  noise: number[][]; // [band][moment] dB
  soft: number[]; // [band] dB gained or lost when struck at half force
  rise?: number; // seconds the strike takes to come up, 0.0015 by default; at 0 the first sample can be a step, heard as a click
}
export interface StrikeTuning { pitch?: number; damping?: number; brightness?: number }
/** Edges of the noise bands (Hz) and moments (ms) where their level is given. */
export const STRUCK_BANDS = [40, 80, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
export const STRUCK_MOMENTS = [0, 0.7, 1.5, 3, 5, 8, 13, 21, 35, 60, 100, 170, 300, 550];
const FULL = 0.9, BLOCK = 32;

const bandOf = (frequency: number): number => { let band = 0; while (band < STRUCK_BANDS.length - 2 && STRUCK_BANDS[band + 1] <= frequency) band++; return band; };
/** dB added for the force of the strike and for the wanted brightness. */
const colour = (table: StruckTable, frequency: number, force: number, brightness: number): number =>
  table.soft[bandOf(frequency)] * clamp((FULL - force) / 0.45, -0.25, 1.6) + brightness * clamp(0.5 + 0.25 * Math.log2(frequency / 1000), 0, 1);

/** One strike; no two are the same. `force` from 0 to 1. */
export function strikeMeasured(table: StruckTable, force: number, { pitch = 1, damping = 1, brightness = 0 }: StrikeTuning = {}): Float32Array {
  const output = new Float32Array(samplesIn(table.seconds)), length = output.length;
  const drift = pitch * (1 + 0.0025 * bipolar());
  for (let i = 0; i < table.modes.length; i += 4) {
    const frequency = table.modes[i] * drift; if (frequency > 0.45 * SAMPLE_RATE) continue;
    const level = decibels(table.modes[i + 1] + colour(table, frequency, force, brightness) + 0.8 * bipolar());
    const step = (2 * Math.PI * frequency) / SAMPLE_RATE, fall = Math.exp(-damping / (table.modes[i + 2] * SAMPLE_RATE));
    // the struck spot moves a little: high modes start a little differently each time, low ones the same way
    const phase = 2 * Math.PI * (table.modes[i + 3] + 0.12 * bipolar() * Math.min(1, frequency / 3000));
    const c = Math.cos(step) * fall, s = Math.sin(step) * fall, last = Math.min(length, Math.ceil((table.modes[i + 2] * SAMPLE_RATE * Math.log(Math.max(2, level / 1e-5))) / damping));
    let re = level * Math.cos(phase), im = level * Math.sin(phase);
    for (let k = 0; k < last; k++) { output[k] += re; const next = re * c - im * s; im = im * c + re * s; re = next; }
  }
  const times = STRUCK_MOMENTS.map((moment) => (moment / 1000) * SAMPLE_RATE / (moment > 20 ? damping : 1));
  let tilt = 0;
  table.noise.forEach((levels, band) => {
    const low = STRUCK_BANDS[band] * (band < 6 ? pitch : 1), high = Math.min(STRUCK_BANDS[band + 1] * (band < 6 ? pitch : 1), 0.44 * SAMPLE_RATE), centre = Math.sqrt(low * high);
    tilt = 0.6 * tilt + 0.5 * bipolar();
    const extra = colour(table, centre, force, brightness) + tilt;
    if (Math.max(...levels) + extra < -85 || low >= high) return;
    // two resonators in a row, as wide as the band
    const w = (2 * Math.PI * centre) / SAMPLE_RATE, alpha = (Math.sin(w) * (high - low)) / (2 * centre), b = alpha / (1 + alpha), a1 = (-2 * Math.cos(w)) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha);
    const norm = Math.sqrt(3 / ((Math.PI * (high - low)) / SAMPLE_RATE)) * 1.05;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, moment = 0, gain = 0;
    const warm = Math.min(400, Math.round((2 * SAMPLE_RATE) / (high - low))); // the filter is already running when the stick lands
    for (let k = -warm; k < length; k += BLOCK) {
      while (moment < times.length - 2 && k > times[moment + 1]) moment++;
      const along = (Math.max(0, k + BLOCK) - times[moment]) / (times[moment + 1] - times[moment]);
      // past the last measured moment the noise keeps falling, whatever the last two numbers say
      const slope = levels[moment + 1] - levels[moment];
      const target = along <= 1 ? levels[moment] + slope * along : levels[moment + 1] + Math.min(slope, -12) * (along - 1);
      const next = target + extra < -95 ? 0 : decibels(target + extra);
      if (k <= 0) gain = decibels(levels[0] + extra);
      const step = (next - gain) / BLOCK;
      for (let i = k; i < Math.min(length, k + BLOCK); i++) {
        const x = 2 * uniform() - 1, y = b * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x;
        const z = b * (y - y2) - a1 * z1 - a2 * z2; y2 = y1; y1 = y; z2 = z1; z1 = z;
        if (i >= 0) { gain += step; output[i] += norm * gain * z; }
      }
      if (next === 0 && k > times[times.length - 2]) break;
    }
  });
  const rise = Math.min(length, samplesIn(table.rise ?? 0.0015)); for (let k = 0; k < rise; k++) output[k] *= 0.5 - 0.5 * Math.cos((Math.PI * k) / rise);
  const fade = Math.min(length, samplesIn(Math.max(0.01, 0.15 * table.seconds))); for (let k = 0; k < fade; k++) output[length - 1 - k] *= k / fade;
  return output;
}
