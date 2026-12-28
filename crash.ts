/**
 * A larger, denser crash than the kit's. A thin plate has as many modes per hertz
 * low as high, so the modes are spread evenly in hertz, enough of them to blur
 * into a wash instead of ringing as separate tones. The blow starts low, climbs
 * into the high modes, then the highs die first and the low wash is left.
 */
import { clamp, decibels, finish, gaussian, readCurve, ringModes, samplesIn, uniform, withSeed, type Curve, type Mode } from "./drumModes.ts";

const LOWEST = 240;
const HIGHEST = 16000;
const LEVEL: Curve = [[240, -20], [500, -9], [1000, -7], [2500, -5], [5000, -3], [9000, -5], [16000, -14]];
const DECAY: Curve = [[240, 1.5], [1000, 1.35], [3000, 1.1], [6000, 0.8], [10000, 0.5], [16000, 0.28]];
/** Seconds the energy takes to reach these modes. */
const CLIMB: Curve = [[240, 0.002], [1000, 0.006], [4000, 0.028], [16000, 0.05]];
const BANDS = 5;

export function largeCrash(force: number, { modes = 1500, seconds = 6, seed = 1 } = {}): Float32Array {
  return withSeed(seed, () => {
    const output = new Float64Array(samplesIn(seconds));
    const width = (HIGHEST - LOWEST) / modes;
    const bands: Mode[][] = Array.from({ length: BANDS }, () => []);
    for (let index = 0; index < modes; index++) {
      const frequency = LOWEST + width * (index + uniform());
      const octaves = Math.log2(frequency / 1000);
      const softness = (1 - force) * -5 * Math.max(0, octaves); // a gentle blow leaves the highs asleep
      const amplitude = decibels(readCurve(LEVEL, frequency) + softness) * gaussian();
      const decay = readCurve(DECAY, frequency) * (0.75 + 0.5 * uniform());
      const band = clamp(Math.floor((BANDS * Math.log(frequency / LOWEST)) / Math.log(HIGHEST / LOWEST)), 0, BANDS - 1);
      bands[band].push([frequency, amplitude, decay]);
    }
    bands.forEach((band, index) => {
      const sound = new Float64Array(output.length);
      ringModes(sound, band);
      const middle = LOWEST * (HIGHEST / LOWEST) ** ((index + 0.5) / BANDS);
      const rate = Math.exp(-1 / samplesIn(readCurve(CLIMB, middle)));
      let missing = 1;
      for (let sample = 0; sample < output.length; sample++) {
        missing *= rate;
        output[sample] += sound[sample] * (1 - 0.8 * missing);
      }
    });
    // the wash goes down to silence instead of being cut
    const fade = samplesIn(1.5);
    for (let index = 0; index < fade; index++) output[output.length - 1 - index] *= (index / fade) ** 2;
    return finish(output);
  });
}
