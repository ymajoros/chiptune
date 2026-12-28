/**
 * A drummer instead of a sample player: every strike is computed for its own
 * force and none is reused. The sounds come from acousticDrums.ts; drums without
 * a table there are taken from the ordinary kit.
 */
import { SAMPLE_RATE, bipolar, clamp, decibels, perceivedLevel, samplesIn, uniform, withSeed } from "./drumModes.ts";
import { strikeTable, type DrumTable, type Tuning } from "./acousticDrums.ts";
import * as tables from "./drumTables.ts";
import { strikeDrum } from "./drums.ts";

export interface DrumHit { start: number; pitch: number; velocity: number }
export interface DrummerSettings {
  kick?: Tuning & { model?: "damped" | "open" };
  snare?: Tuning & { model?: "deep" | "tight" };
  hats?: Tuning & { /** 0 held tight, 1 barely touching. */ looseness?: number };
  cymbals?: Tuning;
  toms?: Tuning;
  /** Pairs of hands in a clap. */
  hands?: number;
  seed?: number;
}

/** Resting frequencies of the General MIDI toms, low to high, against the measured 18- and 14-inch ones. */
const TOMS: Record<number, [table: DrumTable, pitch: number]> = {
  41: [tables.tomLow, 1], 43: [tables.tomLow, 1.18], 45: [tables.tomLow, 1.42],
  47: [tables.tomHigh, 1.08], 48: [tables.tomHigh, 1.28], 50: [tables.tomHigh, 1.5],
};

function clapping(force: number, hands: number): Float32Array {
  const output = new Float32Array(samplesIn(tables.clap.seconds + 0.03));
  for (let hand = 0; hand < hands; hand++) {
    const clap = strikeTable(tables.clap, force, { pitch: 1 + 0.12 * bipolar(), damping: 1 + 0.2 * bipolar() });
    const late = samplesIn(0.022 * uniform() * uniform());
    for (let sample = 0; sample < clap.length; sample++) output[late + sample] += clap[sample];
  }
  return output;
}

function strike({ pitch, velocity }: DrumHit, settings: DrummerSettings): { samples: Float32Array; level: number } {
  const force = clamp(velocity / 127, 0.05, 1);
  switch (pitch) {
    case 35: case 36:
      return { samples: strikeTable(settings.kick?.model === "open" ? tables.kickOpen : tables.kickDamped, force, settings.kick), level: -22.9 };
    case 38: case 40:
      return { samples: strikeTable(settings.snare?.model === "tight" ? tables.snareTight : tables.snareDeep, force, settings.snare), level: -22 };
    case 39: return { samples: clapping(force, settings.hands ?? 3), level: -20.2 };
    case 42: case 44: {
      const loose = uniform() < (settings.hats?.looseness ?? 0.2) * (0.5 + 0.6 * force);
      return { samples: strikeTable(loose ? tables.hatLoose : tables.hatClosed, force, settings.hats), level: loose ? -35 : -36 };
    }
    case 46: return { samples: strikeTable({ ...tables.hatLoose, seconds: 1.2 }, force, { ...settings.hats, damping: 0.4 }), level: -32.5 };
    case 49: case 57: return { samples: strikeTable(tables.crash, force, settings.cymbals), level: -22.3 };
    case 51: case 59: return { samples: strikeTable(tables.ride, force, settings.cymbals), level: -30.4 };
    default: {
      const tom = TOMS[pitch];
      if (!tom) return { samples: strikeDrum(pitch, velocity), level: Number.NaN };
      return { samples: strikeTable(tom[0], force, { ...settings.toms, pitch: tom[1] * (settings.toms?.pitch ?? 1) }), level: -17.5 };
    }
  }
}

const HATS = [42, 44, 46];
/** The strikes of `hits`, mixed into one mono track of `seconds`. */
export function playDrums(hits: DrumHit[], seconds: number, settings: DrummerSettings = {}): Float32Array {
  const output = new Float32Array(samplesIn(seconds));
  hits.forEach((hit, index) => {
    const { samples, level } = withSeed((settings.seed ?? 1) * 10007 + index, () => strike(hit, settings));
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
