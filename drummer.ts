/**
 * A drummer instead of a sample player: every strike is computed for its own
 * force, none is reused, and none goes through the kit's soft clipping. Hats sit
 * between closed and slightly loose, as a foot never holds them quite still.
 */
import {
  SAMPLE_RATE, bendDown, bipolar, clamp, decibels, finish, modeCloud, nearModes, perceivedLevel, ringModes,
  samplesIn, withSeed,
} from "./drumModes.ts";
import { handClap, hiHat, snareDrum } from "./drumKit.ts";
import { largeCrash } from "./crash.ts";
import { strikeDrum } from "./drums.ts";

export interface DrumHit { start: number; pitch: number; velocity: number }
export interface DrummerSettings {
  kick?: { fundamental?: number; length?: number; click?: number };
  snare?: { pitch?: number; wireLength?: number; wireBrightness?: number };
  /** 0 pressed together, 0.3 clearly loose. */
  hatLooseness?: number;
  seed?: number;
}

/** Undo `saturate(samples, drive)`, whose output peaks at one. */
function unsaturated(samples: Float32Array, drive: number): Float32Array {
  const limit = Math.tanh(drive);
  return samples.map((sample) => Math.atanh(clamp(sample * limit, -limit, limit)) / drive);
}

/** The kit's bass drum without its clipping. The beater never lands twice at the same spot, nor stays on the head as long. */
function kick(force: number, { fundamental = 58, length = 0.14, click = 1 } = {}): Float32Array {
  const decay = length * 0.36 * (1 + 0.12 * bipolar());
  const output = new Float64Array(samplesIn(0.42 + length));
  const boost = 8 * (force - 0.85) + 20 * Math.log10(click) + 3 * bipolar();
  ringModes(output, [
    ...nearModes(fundamental * 0.94 * (1 + 0.012 * bipolar()), [
      [1, 3, decay], [1, -16, decay * 2.6], [1.72, 5 + 2.5 * bipolar(), decay * 0.72], [2.75, -7 + 3 * bipolar(), decay * 0.5],
      [3, -8 + 3 * bipolar(), decay * 0.42], [3.6, -13, decay * 0.4], [4.3, -16, decay * 0.35],
    ]),
    ...modeCloud({
      instrument: 11, count: 70, lowest: 260, highest: 9000, perOctave: 1, boost,
      level: [[260, -12], [600, -19], [1200, -12], [2200, -8], [4000, -7], [6500, -15], [9000, -28]],
      decay: [[260, 0.02], [1000, 0.017], [3000, 0.013], [9000, 0.007]],
    }),
  ]);
  return finish(bendDown(output, 0.17 * (0.4 + 0.6 * force), 0.022));
}

function strike({ pitch, velocity }: DrumHit, settings: DrummerSettings, seed: number): { samples: Float32Array; level: number } {
  const force = clamp(velocity / 127, 0.05, 1);
  const loose = settings.hatLooseness ?? 0.05;
  switch (pitch) {
    case 35: case 36: return { samples: kick(force, settings.kick), level: -22.9 };
    case 38: case 40: return { samples: unsaturated(snareDrum(force, settings.snare), 0.5 + 1.3 * force), level: -22 };
    case 39: return { samples: unsaturated(handClap(), 1.6), level: -20.2 };
    case 42: case 44: return { samples: hiHat(Math.max(0.001, loose * (0.6 + 0.8 * Math.abs(bipolar()) + 0.6 * force)), force), level: -36 };
    case 46: return { samples: hiHat(0.5 + 0.2 * bipolar(), force), level: -32.5 };
    case 49: case 57: return { samples: largeCrash(force, { seed }), level: -22.3 };
    default: return { samples: strikeDrum(pitch, velocity), level: Number.NaN };
  }
}

const HATS = [42, 44, 46];
/** The strikes of `hits`, mixed into one mono track of `seconds`. */
export function playDrums(hits: DrumHit[], seconds: number, settings: DrummerSettings = {}): Float32Array {
  const output = new Float32Array(samplesIn(seconds));
  hits.forEach((hit, index) => {
    const seed = (settings.seed ?? 1) * 10007 + index;
    const { samples, level } = withSeed(seed, () => strike(hit, settings, seed));
    const gain = Number.isNaN(level) ? 1 : decibels(level + 1.5 - perceivedLevel(samples)) * (hit.velocity / 127) ** 1.2;
    const start = Math.round(hit.start * SAMPLE_RATE);
    const next = HATS.includes(hit.pitch) ? hits.slice(index + 1, index + 12).find((other) => HATS.includes(other.pitch)) : undefined;
    const stop = next ? Math.round((next.start - hit.start) * SAMPLE_RATE) : Infinity;
    let hold = 1;
    for (let sample = 0; sample < samples.length && start + sample < output.length; sample++) {
      if (sample > stop) hold *= 0.9965; // the next hat stroke stops this one within milliseconds
      output[start + sample] += gain * hold * samples[sample];
    }
  });
  return output;
}
