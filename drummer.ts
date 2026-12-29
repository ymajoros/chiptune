/**
 * A drummer instead of a sample player: every strike is computed for its own
 * force and none is reused. The sounds come from acousticDrums.ts; drums without
 * a table there are taken from the ordinary kit.
 */
import { SAMPLE_RATE, bipolar, clamp, decibels, perceivedLevel, samplesIn, uniform, withSeed } from "./drumModes.ts";
import { strikeTable, type DrumTable, type Tuning } from "./acousticDrums.ts";
import * as tables from "./drumTables.ts";
import * as rock from "./rockKitTables.ts";
import { strikeMeasured, type StruckTable } from "./struckPartials.ts";
import { strikeDrum } from "./drums.ts";

export interface DrumHit { start: number; pitch: number; velocity: number }
export interface DrummerSettings {
  /** "rock": a big kit measured strike by strike (struckPartials.ts). Without it, the softer kit of acousticDrums.ts. */
  kit?: "rock";
  kick?: Tuning & { model?: "damped" | "open" };
  snare?: Tuning & { model?: "deep" | "tight" };
  hats?: Tuning & { /** 0 held tight, 1 barely touching. */ looseness?: number };
  cymbals?: Tuning;
  toms?: Tuning;
  /** Measured drums of one's own, by MIDI pitch; they replace those of the kit. */
  own?: Record<number, StruckTable>;
  /** Pairs of hands in a clap. */
  hands?: number;
  /** People snapping their fingers: when set, it replaces the clap. */
  fingers?: number;
  seed?: number;
}

/** Resting frequencies of the General MIDI toms, low to high, against the measured 18- and 14-inch ones. */
const TOMS: Record<number, [table: DrumTable, pitch: number]> = {
  41: [tables.tomLow, 1], 43: [tables.tomLow, 1.18], 45: [tables.tomLow, 1.42],
  47: [tables.tomHigh, 1.08], 48: [tables.tomHigh, 1.28], 50: [tables.tomHigh, 1.5],
};

/** The rock kit's toms, against its measured 10-, 13- and 16-inch ones. */
const ROCK_TOMS: Record<number, [table: StruckTable, pitch: number]> = {
  41: [rock.tomLow, 1], 43: [rock.tomLow, 1.2], 45: [rock.tomMiddle, 0.88],
  47: [rock.tomMiddle, 1.02], 48: [rock.tomHigh, 0.86], 50: [rock.tomHigh, 1],
};

/** A strike on the rock kit, or nothing when the kit has no such drum. */
function strikeRock(pitch: number, force: number, settings: DrummerSettings): { samples: Float32Array; level: number } | undefined {
  switch (pitch) {
    case 35: case 36: return { samples: strikeMeasured(rock.kick, force, settings.kick), level: -22.9 };
    case 37: return { samples: strikeMeasured(rock.sideStick, force, settings.snare), level: -26 };
    case 38: case 40: return { samples: strikeMeasured(settings.snare?.model === "tight" ? rock.snareTight : rock.snareDeep, force, settings.snare), level: -22 };
    case 42: case 44: {
      const loose = uniform() < (settings.hats?.looseness ?? 0.2) * (0.5 + 0.6 * force);
      return { samples: strikeMeasured(loose ? rock.hatHalf : pitch === 44 || force < 0.45 ? rock.hatTight : rock.hatClosed, force, settings.hats), level: loose ? -35 : -36 };
    }
    case 46: return { samples: strikeMeasured(rock.hatOpen, force, settings.hats), level: -32.5 };
    case 49: case 57: return { samples: strikeMeasured(rock.crash, force, settings.cymbals), level: -22.3 };
    case 51: case 59: return { samples: strikeMeasured(rock.ride, force, settings.cymbals), level: -30.4 };
  }
  const tom = ROCK_TOMS[pitch];
  return tom && { samples: strikeMeasured(tom[0], force, { ...settings.toms, pitch: tom[1] * (settings.toms?.pitch ?? 1) }), level: -17.5 };
}

function clapping(force: number, hands: number): Float32Array {
  const output = new Float32Array(samplesIn(tables.clap.seconds + 0.03));
  for (let hand = 0; hand < hands; hand++) {
    const clap = strikeTable(tables.clap, force, { pitch: 1 + 0.12 * bipolar(), damping: 1 + 0.2 * bipolar() });
    const late = samplesIn(0.022 * uniform() * uniform());
    for (let sample = 0; sample < clap.length; sample++) output[late + sample] += clap[sample];
  }
  return output;
}

/**
 * Snapping fingers: the middle finger hits the palm and the closed hand rings
 * once, near 2.1 kHz, losing 20 dB in about 5 ms. Two weaker resonances sit
 * above it. Measured on sixteen CC0 snaps from seven recordings.
 */
function snapping(force: number, people: number): Float32Array {
  const output = new Float32Array(samplesIn(0.11));
  for (let person = 0; person < people; person++) {
    const hollow = (person % 2 ? 2450 : 2110) * (1 + 0.035 * bipolar());
    const start = samplesIn(0.009 + (person ? 0.004 + 0.009 * uniform() : 0));
    const loudness = person ? 0.55 + 0.25 * uniform() : 1;
    // frequency, level, rise and fall in seconds
    const resonances = [
      [hollow, 1, 0.0006, 0.0021], [hollow * 1.13, 0.22, 0.0005, 0.0016],
      [hollow * (2.2 + 0.1 * bipolar()), 0.5 * (0.6 + 0.4 * force), 0.0003, 0.0013],
      [hollow * (3.75 + 0.2 * bipolar()), 0.5 * force, 0.0002, 0.0009],
    ].map(([frequency, level, rise, fall]) => ({ frequency, level, rise, fall, phase: 6.283 * uniform() }));
    let slide = 0, skin = 0, body = 0;
    for (let sample = 0; start + sample < output.length; sample++) {
      const time = sample / SAMPLE_RATE;
      const noise = bipolar();
      let value = 0;
      if (time < 0.03) for (const { frequency, level, rise, fall, phase } of resonances)
        value += level * (1 - Math.exp(-time / rise)) * Math.exp(-time / fall) * Math.sin(2 * Math.PI * frequency * time + phase);
      skin += 0.35 * (noise - skin);
      body += 0.09 * (skin - body);
      value += (skin - body) * (0.32 * Math.exp(-time / 0.0022) + 0.035 * Math.exp(-time / 0.012));
      output[start + sample] += loudness * value;
    }
    // the finger slides on the thumb just before
    for (let sample = 0; sample < start; sample++) {
      slide += 0.4 * (bipolar() - slide);
      output[sample] += loudness * 0.012 * slide * (sample / start);
    }
  }
  return output;
}

function strike({ pitch, velocity }: DrumHit, settings: DrummerSettings): { samples: Float32Array; level: number } {
  const force = clamp(velocity / 127, 0.05, 1);
  const own = settings.own?.[pitch];
  if (own) return { samples: strikeMeasured(own, force), level: -24 };
  const struck = settings.kit === "rock" ? strikeRock(pitch, force, settings) : undefined;
  if (struck) return struck;
  switch (pitch) {
    case 35: case 36:
      return { samples: strikeTable(settings.kick?.model === "open" ? tables.kickOpen : tables.kickDamped, force, settings.kick), level: -22.9 };
    case 38: case 40:
      return { samples: strikeTable(settings.snare?.model === "tight" ? tables.snareTight : tables.snareDeep, force, settings.snare), level: -22 };
    case 39: return settings.fingers ? { samples: snapping(force, settings.fingers), level: -20.2 } : { samples: clapping(force, settings.hands ?? 3), level: -20.2 };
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
