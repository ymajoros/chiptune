/**
 * Drums whose balance was checked, band by band and moment by moment, against
 * recordings of real ones. A skin rings on a few low modes; everything above is
 * so dense and so short that it is noise with a colour that changes: the stick or
 * the beater first, then, some ten milliseconds later, the snare wires falling
 * back on the lower head. The tables hold levels and durations, never sound.
 */
import { SAMPLE_RATE, bendDown, bipolar, decibels, ringModes, samplesIn, seededRandom, uniform, type Mode } from "./drumModes.ts";

/** Edges of the noise bands, Hz. */
export const BAND_EDGES = [40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
/** Moments at which the tables give the level of each band, seconds. */
export const MOMENTS = [0.002, 0.0085, 0.0185, 0.0375, 0.075, 0.15, 0.3];

export interface DrumTable {
  seconds: number;
  /** Time the stick or beater stays on the head, seconds: it rounds the start of the low modes. */
  contact: number;
  /** How far the pitch starts above its resting place (1 = an octave), and how fast it settles. */
  glide: [rise: number, settle: number];
  modes: [frequency: number, level: number, decay: number][];
  /** For each band, the level in dB at each of MOMENTS. */
  noise: number[][];
  /** For each band, dB gained when struck softly rather than firmly (mostly negative at the top). */
  soft: number[];
}

export interface Tuning {
  /** 1 = as measured, 0.8 = lower. */
  pitch?: number;
  /** Above 1 the sound dies sooner, as under tape or a cushion. */
  damping?: number;
  /** dB added at 4 kHz and above, half of it at 1 kHz. */
  brightness?: number;
}

const FIRM = 0.85;
/** Below this the shell and the heads answer the same way every time; above, every strike is new. */
const SAME_BELOW = 800;

/** Two-pole band-pass, twice, driven by noise whose level follows `levels`. */
function addNoiseBand(output: Float64Array, frequency: number, levels: number[], damping: number): void {
  const gain = Math.tan((Math.PI * Math.min(frequency, SAMPLE_RATE * 0.42)) / SAMPLE_RATE);
  const loss = 1 / 1.6;
  const scale = 1 / (1 + gain * (gain + loss));
  const width = Math.sqrt(SAMPLE_RATE / frequency) * 0.3; // same loudness whatever the width of the band
  let first1 = 0, first2 = 0, second1 = 0, second2 = 0;
  let segment = 0;
  let level = levels[0];
  const times = MOMENTS.map((moment) => Math.round((moment * SAMPLE_RATE) / (moment > 0.02 ? damping : 1)));
  // after the last moment the sound goes on dying at its last pace, never slower than 12 dB a second
  const last = levels.length - 1;
  const fall = Math.max(12, (levels[last - 1] - levels[last]) / (MOMENTS[last] - MOMENTS[last - 1])) * damping;
  let step = 0;
  // the blow itself: one push, with as much energy as the noise of the first milliseconds
  const own = seededRandom(Math.round(Math.log2(frequency) * 1.5) + 300);
  const fresh = frequency < SAME_BELOW ? 0.18 : 1;
  const kept = Math.sqrt(1 - fresh * fresh);
  let push = decibels(levels[0]) * 9 * (fresh === 1 && uniform() < 0.5 ? -1 : 1);
  let amplitude = 0;
  for (let sample = 0; sample < output.length; sample++) {
    if ((sample & 15) === 0) {
      while (segment < times.length - 1 && sample >= times[segment + 1]) segment++;
      const next = Math.min(segment + 1, times.length - 1);
      const from = next - 1;
      level = sample < times[0] ? levels[0] : levels[from] + ((levels[next] - levels[from]) * (sample - times[from])) / (times[next] - times[from]);
      if (sample > times[times.length - 1]) level = levels[levels.length - 1] - (fall * (sample - times[times.length - 1])) / SAMPLE_RATE;
      if (level < -95 && sample > times[times.length - 1]) return;
      step = (decibels(level) - amplitude) / 16;
    }
    amplitude += step;
    const input = width * (amplitude * (fresh * (uniform() + uniform() + uniform() - 1.5) + (kept && kept * (own() + own() + own() - 1.5))) * 2 + push);
    push = 0;
    let difference = input - first2;
    let band = scale * (first1 + gain * difference);
    let low = first2 + gain * band;
    first1 = 2 * band - first1;
    first2 = 2 * low - first2;
    difference = loss * band - second2;
    band = scale * (second1 + gain * difference);
    low = second2 + gain * band;
    second1 = 2 * band - second1;
    second2 = 2 * low - second2;
    output[sample] += loss * band;
  }
}

/** One dry strike, at an arbitrary level. No two are the same. */
export function strikeTable(table: DrumTable, force: number, { pitch = 1, damping = 1, brightness = 0 }: Tuning = {}): Float32Array {
  const output = new Float64Array(samplesIn(table.seconds));
  const softness = (FIRM - force) / 0.5;
  const softAt = (frequency: number): number => {
    const band = BAND_EDGES.findIndex((edge) => edge > frequency) - 1;
    return table.soft[Math.max(0, band)] * softness;
  };
  const spread = 1 + 0.003 * bipolar();
  ringModes(output, table.modes.map(([frequency, level, decay]): Mode => [
    frequency * pitch * spread * (1 + 0.002 * bipolar()),
    decibels(level + softAt(frequency) + 1.1 * bipolar()),
    (decay * (1 + 0.06 * bipolar())) / damping,
  ]));
  const contact = samplesIn(table.contact * (1.25 - 0.3 * force) * (1 + 0.1 * bipolar()));
  for (let sample = 0; sample < contact; sample++) output[sample] *= 0.5 - 0.5 * Math.cos((Math.PI * sample) / contact);
  const bent = Float64Array.from(table.glide[0] ? bendDown(output, table.glide[0] * (0.4 + 0.6 * force), table.glide[1]) : output);
  let tilt = 1.2 * bipolar();
  table.noise.forEach((levels, band) => {
    const frequency = Math.sqrt(BAND_EDGES[band] * BAND_EDGES[band + 1]);
    tilt = 0.6 * tilt + 0.9 * bipolar(); // neighbouring bands vary together
    const extra = tilt + table.soft[band] * softness + brightness * Math.min(1, Math.max(0, 0.5 + 0.25 * Math.log2(frequency / 1000)));
    const moved = frequency < 1000 ? frequency * pitch : frequency * pitch ** 0.4;
    addNoiseBand(bent, moved, levels.map((level) => level + extra), damping);
  });
  const fade = samplesIn(Math.max(0.02, table.seconds * 0.2));
  for (let sample = 0; sample < fade; sample++) bent[bent.length - 1 - sample] *= sample / fade;
  return Float32Array.from(bent);
}
