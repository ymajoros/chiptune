/**
 * drumKit.ts — how each percussion instrument is struck. drums.ts maps General
 * MIDI notes onto these and sets their levels.
 *
 * `force` is 0..1 and changes the timbre, not just the volume: a harder blow
 * wakes more of the high modes. Every function returns one mono strike at an
 * arbitrary level, dry (no room).
 */
import {
  SAMPLE_RATE, bendDown, bipolar, clamp, decibels, finish, gaussian, makeFilter, modeCloud, nearModes,
  peakOf, readCurve, ringModes, samplesIn, saturate, seededRandom, uniform, type Curve, type Mode,
} from "./drumModes.ts";

const TWO_PI = 2 * Math.PI;
/** Extra brightness in dB, zero at a firm ordinary blow. */
const brightness = (force: number, range: number): number => range * (force - 0.85);

// ---- drums ----

/** Two heads answering each other (the note and one about 1.75 times higher), damped, and the felt beater. */
export function bassDrum(force: number, { start = 210, fundamental = 58, length = 0.16, click = 0.5 } = {}): Float32Array {
  const decay = length * 0.36;
  const output = new Float64Array(samplesIn(0.42 + length));
  const boost = brightness(force, 8) + 20 * Math.log10(click / 0.5);
  ringModes(output, [
    ...nearModes(fundamental * 0.94, [
      [1, 3, decay], [1, -16, decay * 2.6], [1.72, 5, decay * 0.72], [2.75, -7, decay * 0.5],
      [3.0, -8, decay * 0.42], [3.6, -13, decay * 0.4], [4.3, -16, decay * 0.35],
    ]),
    ...modeCloud({
      instrument: 11, count: 70, lowest: 260, highest: 9000, perOctave: 1, boost,
      level: [[260, -12], [600, -19], [1200, -12], [2200, -8], [4000, -7], [6500, -15], [9000, -28]],
      decay: [[260, 0.02], [1000, 0.017], [3000, 0.013], [9000, 0.007]],
    }),
  ]);
  const bent = bendDown(output, 0.09 * Math.log2(start / fundamental) * (0.4 + 0.6 * force), 0.022);
  return finish(addSnareBuzz(saturate(bent, 0.5 + 1.5 * force), force, 0.09));
}

/**
 * The snare wires: a handful of springs resting against the lower head. The head
 * throws them, they fall back and hit it, and every impact is a tick. A soft
 * stroke barely lifts them, and they fall silent when the head stops.
 */
function snareWires(length: number, headFrequency: number, force: number, decay: number): Float64Array {
  const output = new Float64Array(length);
  const count = 16;
  const height = new Float64Array(count);
  const speed = new Float64Array(count);
  const stiffness = Array.from({ length: count }, () => 1 + 1.2 * uniform());
  const polarity: number[] = Array.from({ length: count }, () => (uniform() < 0.5 ? -1 : 1));
  const angle1 = (TWO_PI * headFrequency) / SAMPLE_RATE;
  const angle2 = angle1 * 1.83;
  const phase = uniform();
  const loss = Math.exp(-1 / (decay * SAMPLE_RATE));
  const pull = 0.055 * (0.75 + 0.25 / (0.3 + force));
  let amplitude = 1;
  for (let sample = 0; sample < length; sample++, amplitude *= loss) {
    const lift = 1 - 0.02 / (amplitude * force);
    if (lift <= 0) break; // the head no longer moves enough to throw the wires
    const head = amplitude * (Math.sin(angle1 * sample) + 0.5 * Math.sin(angle2 * sample + phase));
    const headSpeed = amplitude * (angle1 * Math.cos(angle1 * sample) + 0.5 * angle2 * Math.cos(angle2 * sample + phase));
    let ticks = 0;
    for (let wire = 0; wire < count; wire++) {
      speed[wire] -= pull * stiffness[wire] * 0.02 * (0.15 + amplitude);
      height[wire] += speed[wire];
      const surface = head * (0.7 + 0.03 * wire);
      if (height[wire] >= surface) continue;
      const impact = headSpeed - speed[wire];
      height[wire] = surface;
      if (impact <= 0) continue;
      speed[wire] += 1.35 * impact;
      ticks += polarity[wire] * impact;
      if (uniform() < 0.3) polarity[wire] = -polarity[wire];
    }
    output[sample] = ticks * lift;
  }
  return output;
}

/** The snare next door buzzes when another drum is struck: it makes the kit one instrument. In place. */
function addSnareBuzz(samples: Float32Array, force: number, amount: number): Float32Array {
  const length = Math.min(samples.length, samplesIn(0.16));
  const wires = snareWires(length, 190, force, 0.05);
  const low = makeFilter(1900, 1, "band");
  const high = makeFilter(4200, 1, "band");
  const delay = samplesIn(0.004);
  const gain = peakOf(samples) * amount * 7;
  for (let sample = 0; sample + delay < length; sample++) {
    samples[sample + delay] += gain * (low(wires[sample]) + high(wires[sample])) * Math.min(1, sample / delay);
  }
  return samples;
}

/** Head, lower head, shell, stick and wires. Past a certain force the stick also catches the rim. */
export function snareDrum(force: number, { pitch = 185, wireLength = 0.13, wireBrightness = 5200 } = {}): Float32Array {
  const length = samplesIn(0.2 + wireLength * 1.9);
  const output = new Float64Array(length);
  const decay = 0.031;
  const boost = brightness(force, 9);
  const rim = clamp((force - 0.9) * 10, 0, 1);
  const rimModes = () => nearModes(1, [[560, -9, 0.03], [905, -8, 0.028], [1240, -9, 0.024], [1730, -12, 0.018]])
    .map(([frequency, amplitude, ring]): Mode => [frequency, amplitude * rim, ring]);
  ringModes(output, [
    ...nearModes(pitch * 1.06, [
      [1, 8, decay], [0.91, 2, decay * 2.1], [1.42, -2, decay * 0.8], [1.59, -1, decay * 0.7], [1.83, -1, decay * 0.6],
      [1.9, -11, decay * 1.9], [2.14, -5, decay], [2.75, -15, decay * 1.9], [2.3, -8, decay * 0.9], [2.65, -9, decay * 0.8],
      [2.92, -10, decay * 0.7], [3.5, -11, decay * 0.8], [4.06, -12, decay * 0.8], [4.6, -13, decay * 0.8],
      [5.13, -14, decay * 0.8], [6.2, -15, decay * 0.7], [7.4, -16, decay * 0.7],
    ]),
    ...(rim ? rimModes() : []),
    ...modeCloud({ // stick
      instrument: 23, count: 90, lowest: 500, highest: 11000, perOctave: 1, boost,
      level: [[500, -11], [900, -7], [2000, -7], [4000, -4], [7000, -7], [11000, -20]],
      decay: [[500, 0.016], [2000, 0.008], [11000, 0.004]],
    }),
    ...modeCloud({ // shell
      instrument: 27, count: 44, lowest: 900, highest: 7500, perOctave: 1, boost,
      level: [[900, -14], [3000, -14], [7500, -17]],
      decay: [[900, 0.034], [3000, 0.03], [7500, 0.024]],
    }),
  ]);

  const wires = snareWires(length, pitch * 1.06, force, wireLength * 0.42);
  const bands = [[0.17, 1.0, 1.0], [0.36, 1.1, 0.8], [0.7, 1.1, 0.75], [1.2, 1.0, 0.9]].map(
    ([ratio, quality, gain]) => ({ filter: makeFilter(wireBrightness * ratio, quality, "band"), gain }),
  );
  const soften = makeFilter(wireBrightness * 1.5, 0.6, "low");
  const wireGain = 60 * decibels(boost * 0.4);
  const removeRumble = makeFilter(130, 0.7, "high");
  for (let sample = 0; sample < length; sample++) {
    let buzz = 0;
    for (const band of bands) buzz += band.gain * band.filter(wires[sample]);
    output[sample] = removeRumble(output[sample] + wireGain * soften(buzz));
  }
  return finish(saturate(bendDown(output, 0.05 * force, 0.012), 0.5 + 1.3 * force));
}

/** The head's note with a slight glide, its other modes soon gone, and the stick. */
export function tom(fundamental: number, decay: number, force: number): Float32Array {
  const output = new Float64Array(samplesIn(0.25 + decay * 4));
  ringModes(output, [
    ...nearModes(fundamental, [
      [1, 2, decay], [1.52, -3, decay * 0.5], [1.7, -6, decay * 0.32], [1.96, -7, decay * 0.36],
      [2.2, -5, decay * 0.3], [2.6, -9, decay * 0.3], [2.95, -8, decay * 0.26], [3.5, -11, decay * 0.22],
    ]),
    ...modeCloud({
      instrument: 31 + Math.round(fundamental), count: 80, lowest: fundamental * 3.6, highest: 9500, perOctave: 1,
      boost: brightness(force, 9),
      level: [[300, -4], [700, -6], [1500, -7], [3500, -8], [6000, -11], [9500, -23]],
      decay: [[300, 0.045], [700, 0.032], [1500, 0.022], [3500, 0.013], [9500, 0.005]],
    }),
  ]);
  const bent = bendDown(output, 0.1 * (0.3 + 0.7 * force), 0.045);
  return finish(addSnareBuzz(saturate(bent, 0.4 + 1.2 * force), force, 0.13));
}

// ---- cymbals ----

const HI_HAT_LOOSE: Curve = [[180, 0.05], [500, 0.4], [1500, 0.55], [4000, 0.5], [9000, 0.34], [16000, 0.24]];
const HI_HAT_TIGHT: Curve = [[180, 0.042], [1000, 0.034], [3000, 0.034], [9000, 0.045], [16000, 0.045]];

/** `openness`: 0 pressed together, 1 free. */
export function hiHat(openness: number, force: number): Float32Array {
  const boost = brightness(force, 11) + 1.5 * bipolar();
  const stretch = 1 + 0.1 * bipolar();
  const output = new Float64Array(samplesIn(openness ? 0.35 + openness : 0.34));
  ringModes(output, [
    ...modeCloud({
      ...HI_HAT_PLATES,
      level: [
        [180, -11], [350, -13], [1500, -11 + 0.3 * boost], [3000, -5 + 0.6 * boost],
        [6000, -3 + 0.8 * boost], [11000, -1 + boost], [16000, -7 + boost],
      ],
      decay: HI_HAT_TIGHT.map(([frequency, tight]) => [
        frequency,
        stretch * (openness ? tight * (readCurve(HI_HAT_LOOSE, frequency) / tight) ** openness : tight * (0.72 + 0.33 * force)),
      ]),
    }),
    ...modeCloud({ // stick
      instrument: 43, count: 60, lowest: 200, highest: 14000, perOctave: 0.6, boost: 0.6 * boost,
      level: [[200, -9], [1000, -18], [2500, -7], [5000, 0], [9000, 0], [14000, -5]],
      decay: [[200, 0.012], [2000, 0.006], [14000, 0.003]],
    }),
  ]);
  return finish(output);
}
const HI_HAT_PLATES = { instrument: 41, count: 340, lowest: 180, highest: 15800, perOctave: 0.25 };

/** Closed by the pedal, without a stick. */
export function pedalHiHat(): Float32Array {
  bipolar(); // the brightness a stick would have had
  const stretch = 1 + 0.1 * bipolar();
  const output = new Float64Array(samplesIn(0.3));
  ringModes(output, modeCloud({
    ...HI_HAT_PLATES,
    level: [[180, -1], [350, -9], [2000, -9], [6000, -4], [11000, -1], [16000, -4]],
    decay: HI_HAT_TIGHT.map(([frequency, tight]) => [frequency, stretch * tight * 0.8]),
  }));
  // the two edges close on each other, they do not click
  const closing = samplesIn(0.007);
  for (let sample = 0; sample < closing; sample++) output[sample] *= sample / closing;
  return finish(output);
}

/** The blow, then energy that takes `bloom` seconds to climb into the high modes, then the long shimmer. */
function cymbal(length: number, bloom: number, blow: Mode[], body: Mode[], shimmer: Mode[]): Float32Array {
  const output = new Float64Array(samplesIn(length));
  const high = new Float64Array(output.length);
  ringModes(output, [...blow, ...body]);
  ringModes(high, shimmer);
  const rate = Math.exp(-1 / (bloom * SAMPLE_RATE));
  let missing = 1;
  for (let sample = 0; sample < output.length; sample++) {
    missing *= rate;
    output[sample] += high[sample] * (1 - 0.85 * missing);
  }
  return finish(output);
}

export function crashCymbal(force: number): Float32Array {
  const boost = brightness(force, 10);
  return cymbal(2.3, 0.018,
    modeCloud({
      instrument: 51, count: 70, lowest: 280, highest: 13000, perOctave: 0.8, boost: 0.5 * boost,
      level: [[280, -20], [450, -4], [700, 0], [1500, -6], [4000, -9], [13000, -14]],
      decay: [[280, 0.022], [1000, 0.014], [13000, 0.005]],
    }),
    modeCloud({
      instrument: 53, count: 90, lowest: 230, highest: 2600,
      level: [[230, -26], [450, -19], [1200, -17], [2600, -10]],
      decay: [[230, 0.8], [1000, 0.75], [2600, 0.65]],
    }),
    modeCloud({
      instrument: 57, count: 420, lowest: 2600, highest: 15500, perOctave: 0.4, boost,
      level: [[2600, -4], [5000, -3], [9000, -5], [15500, -13]],
      decay: [[2600, 0.62], [5000, 0.5], [9000, 0.36], [15500, 0.24]],
    }));
}

/** The "ting" of the stick's tip, a few clear tones that make it a bell, and a quiet shimmer behind. */
export function rideCymbal(force: number): Float32Array {
  const boost = brightness(force, 9);
  const placement = seededRandom(67);
  return cymbal(1.7, 0.004,
    modeCloud({
      instrument: 61, count: 80, lowest: 300, highest: 15000, boost: 0.7 * boost,
      level: [[300, -26], [1000, -17], [2500, -2], [6000, 2], [11000, 4], [15000, 1]],
      decay: [[300, 0.02], [2500, 0.008], [15000, 0.005]],
    }),
    [
      ...modeCloud({
        instrument: 63, count: 60, lowest: 220, highest: 2500,
        level: [[220, -31], [450, -25], [1200, -21], [2500, -16]],
        decay: [[220, 0.6], [2500, 0.5]],
      }),
      ...[2640, 2710, 3500, 3770, 4890, 5930].map((frequency, index): Mode => [
        frequency * (1 + 0.004 * placement()), decibels(-13 - 1.3 * index + 1.5 * bipolar()), 0.42 - 0.045 * index,
      ]),
    ],
    modeCloud({
      instrument: 65, count: 400, lowest: 2500, highest: 15500, perOctave: 0.3, boost,
      level: [[2500, -9], [5000, -5], [9000, -3], [15500, -4]],
      decay: [[2500, 0.36], [5000, 0.24], [9000, 0.12], [15500, 0.07]],
    }));
}

/** The ride's bell, struck with the shoulder of the stick. */
export function rideBell(force: number): Float32Array {
  const output = rideCymbal(0.75 * force);
  const bell = new Float64Array(output.length);
  const placement = seededRandom(97);
  const levels = [-12, -8, -7, -3, -1, -3, -5];
  const decays = [0.5, 0.48, 0.42, 0.36, 0.28, 0.2, 0.14];
  ringModes(bell, [830, 1175, 1690, 2380, 3120, 4260, 5480].map((frequency, index): Mode => [
    frequency * (1 + 0.006 * placement()), decibels(levels[index] + 1.5 * bipolar()), decays[index],
  ]));
  const peak = peakOf(output);
  for (let sample = 0; sample < output.length; sample++) output[sample] = 0.6 * (output[sample] / peak) + 0.3 * bell[sample];
  return finish(output);
}

/** A small thin cymbal, soon gone. */
export function splashCymbal(force: number): Float32Array {
  const boost = brightness(force, 10);
  const decay: Curve = [[250, 0.2], [2500, 0.24], [6000, 0.19], [15500, 0.12]];
  return cymbal(0.95, 0.005,
    modeCloud({
      instrument: 85, count: 60, lowest: 350, highest: 14000, perOctave: 0.7, boost: 0.5 * boost,
      level: [[350, -20], [1000, -6], [4000, -2], [14000, -6]], decay: [[350, 0.02], [14000, 0.005]],
    }),
    modeCloud({ instrument: 86, count: 70, lowest: 260, highest: 2600, level: [[260, -28], [900, -15], [2600, -8]], decay }),
    modeCloud({
      instrument: 87, count: 320, lowest: 2600, highest: 15500, perOctave: 0.4, boost,
      level: [[2600, -6], [6000, -2], [15500, -6]], decay,
    }));
}

/** Turned-up edges: harsher and lower. */
export function chinaCymbal(force: number): Float32Array {
  const boost = brightness(force, 10);
  const decay: Curve = [[250, 0.3], [2500, 0.34], [6000, 0.26], [15500, 0.13]];
  return cymbal(1.4, 0.01,
    modeCloud({
      instrument: 75, count: 60, lowest: 350, highest: 14000, perOctave: 0.7, boost: 0.5 * boost,
      level: [[350, -8], [900, 0], [3000, -3], [14000, -10]], decay: [[350, 0.02], [14000, 0.005]],
    }),
    modeCloud({ instrument: 76, count: 70, lowest: 260, highest: 2600, level: [[260, -20], [600, -9], [2600, -6]], decay }),
    modeCloud({
      instrument: 77, count: 320, lowest: 2600, highest: 15500, perOctave: 0.4, boost,
      level: [[2600, -3], [5000, -4], [15500, -13]], decay,
    }));
}

// ---- hands, wood and small metal ----

/** The stick laid across the rim: wood, dry. */
export function sideStick(force: number): Float32Array {
  const output = new Float64Array(samplesIn(0.32));
  ringModes(output, [
    ...nearModes(1, [
      [776, -6, 0.014], [964, -5, 0.015], [1208, 2, 0.016], [1300, 0, 0.014],
      [1437, -3, 0.012], [2067, -1, 0.011], [3080, 3, 0.013], [4300, 0, 0.01],
    ]),
    ...modeCloud({
      instrument: 71, count: 90, lowest: 200, highest: 12000, perOctave: 0.8, boost: brightness(force, 6),
      level: [[200, -15], [500, -11], [1200, -3], [3000, 1], [6000, 2], [12000, -9]],
      decay: [[200, 0.016], [1500, 0.016], [6000, 0.026], [12000, 0.022]],
    }),
  ]);
  return finish(output);
}

/** Several palms that meet almost together, and the air they trap. */
export function handClap(): Float32Array {
  const output = new Float64Array(samplesIn(0.42));
  const times = [0, 0.007 + 0.004 * uniform(), 0.016 + 0.005 * uniform(), 0.026 + 0.004 * uniform()];
  times.forEach((time, index) => {
    const last = index === times.length - 1;
    const hollow = 0.85 + 0.3 * uniform();
    ringModes(output.subarray(samplesIn(time)), [
      [720 * hollow, decibels(-9), 0.009], [1180 * hollow, decibels(-3), 0.008],
      ...modeCloud({
        instrument: 81 + index, count: 70, lowest: 350, highest: 11000, perOctave: 0.8, boost: last ? 0 : -3,
        level: [[350, -13], [800, -4], [1500, 0], [3000, -2], [6000, -3], [11000, -9]],
        decay: last ? [[350, 0.04], [1500, 0.034], [11000, 0.022]] : [[350, 0.007], [11000, 0.004]],
      }),
    ]);
  });
  return finish(saturate(output, 1.6));
}

/** Eight pairs of jingles that rattle against each other a few times, ever more softly. */
export function tambourine(): Float32Array {
  const output = new Float64Array(samplesIn(0.36));
  const placement = seededRandom(91);
  for (let pair = 0; pair < 8; pair++) {
    const tones = Array.from({ length: 7 }, (): Mode => [3600 + 9500 * placement(), 0.25 + 0.75 * placement(), 0.022 + 0.04 * placement()]);
    let time = 0.006 * uniform();
    let strength = 0.6 + 0.4 * uniform();
    for (let hit = 0; hit < 4; hit++) {
      const amount = strength;
      ringModes(output.subarray(samplesIn(time)), tones.map(([frequency, amplitude, decay]): Mode => [frequency, amount * amplitude * gaussian(), decay]));
      time += 0.008 + 0.014 * uniform();
      strength *= 0.55;
    }
  }
  return finish(output);
}

/** Folded sheet metal: two tones that dominate, and the rest of it clanking. */
export function cowbell(): Float32Array {
  const output = new Float64Array(samplesIn(0.42));
  ringModes(output, [
    ...nearModes(1, [
      [562, 0, 0.075], [845, 1, 0.07], [1410, -9, 0.045], [1960, -8, 0.04],
      [2630, -9, 0.032], [3340, -11, 0.028], [4480, -13, 0.022], [5900, -17, 0.018],
    ]),
    ...modeCloud({
      instrument: 101, count: 50, lowest: 500, highest: 11000, perOctave: 0.7,
      level: [[500, -14], [2500, -6], [11000, -5]], decay: [[500, 0.01], [3000, 0.012], [11000, 0.008]],
    }),
  ]);
  return finish(saturate(output, 1.3));
}

interface ObjectOptions {
  blow?: number; // dB of the impact against the tones
  blowTilt?: number; // dB from its lowest to its highest mode
  lowest?: number; // Hz
  highest?: number; // Hz
  dryness?: number; // decay of the impact, seconds
  glide?: number; // how far the pitch starts sharp
  drive?: number;
}

/** A small percussion: a few tones [Hz, dB, decay], a short impact, possibly a glide. */
export function smallObject(length: number, tones: [number, number, number][], options: ObjectOptions = {}): Float32Array {
  const { blow = -8, blowTilt = -8, lowest = 400, highest = 14000, dryness = 0.005, glide = 0, drive = 0.8 } = options;
  const output = new Float64Array(samplesIn(length));
  ringModes(output, [
    ...nearModes(1, tones),
    ...modeCloud({
      instrument: Math.round(tones[0][0]), count: 50, lowest, highest, perOctave: 0.8,
      level: [[lowest, blow], [highest, blow + blowTilt]], decay: [[lowest, dryness * 2], [highest, dryness]],
    }),
  ]);
  return finish(glide ? saturate(bendDown(output, glide, 0.03), drive) : saturate(output, drive));
}

/** A skin on a small shell: bongo, conga. On a timbale the metal shell sounds too. */
export function handDrum(fundamental: number, decay: number, metalShell = false): Float32Array {
  const shell: [number, number, number][] = metalShell
    ? [[1.95, -8, 0.07], [3.1, -9, 0.075], [5.3, -8, 0.07], [7.9, -8, 0.06], [10.6, -10, 0.05], [15.7, -13, 0.035]]
    : [];
  const skin: [number, number, number][] = [
    [1, 0, decay], [1.6, -11, decay * 0.45], [2.14, -13, decay * 0.35], [2.65, -14, decay * 0.3],
    [3.5, -15, decay * 0.25], [4.6, -17, decay * 0.2],
  ];
  return smallObject(
    decay * 5 + 0.1,
    [...skin, ...shell].map(([ratio, level, ring]) => [fundamental * ratio, level, ring]),
    metalShell
      ? { blow: -5, blowTilt: 0, lowest: fundamental * 2, highest: 14000, dryness: 0.012, glide: 0.03, drive: 1 }
      : { blow: -10, blowTilt: -8, lowest: fundamental * 2, highest: 9000, dryness: 0.006, glide: 0.03, drive: 1 },
  );
}

type Band = [frequency: number, quality: number, gain: number];

/** Grains against a shell (maracas, cabasa): `count` impacts within `spread` seconds, crowded towards the start as `bunching` grows. */
export function rattle(length: number, bands: Band[], start: number, spread: number, count: number, bunching: number): Float32Array {
  const output = new Float64Array(samplesIn(length));
  for (let grain = 0; grain < count; grain++) {
    const at = samplesIn(start + spread * ((bipolar() + 1) / 2) ** bunching);
    if (at < output.length) output[at] += bipolar();
  }
  return finish(throughBands(output, bands));
}

function throughBands(samples: Float64Array, bands: Band[]): Float64Array {
  const filters = bands.map(([frequency, quality, gain]) => ({ filter: makeFilter(frequency, quality, "band"), gain }));
  return samples.map((sample) => filters.reduce((sum, { filter, gain }) => sum + gain * filter(sample), 0));
}

/** An egg of grains: a few hundred small impacts, crowded in the middle of the gesture. */
export function shaker(): Float32Array {
  const output = new Float64Array(samplesIn(0.16));
  for (let grain = 0; grain < 260; grain++) {
    const time = 0.02 + 0.017 * gaussian() + (uniform() < 0.35 ? 0.03 * uniform() : 0);
    if (time > 0 && time < 0.14) output[samplesIn(time)] += gaussian();
  }
  return finish(throughBands(output, [[5600, 2.2, 1.2], [8600, 2, 1], [3400, 1.5, 0.35]]));
}

/** Teeth scraped one after the other: guiro. */
export function scraper(length: number, teeth: number): Float32Array {
  const output = new Float64Array(samplesIn(length + 0.06));
  for (let tooth = 0; tooth < teeth; tooth++) {
    const position = tooth / teeth;
    const strength = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, position * 1.1 + 0.1));
    ringModes(output.subarray(samplesIn(length * position + 0.0012 * (bipolar() + 1))), ([
      [1380, 0.25, 0.004], [2650, 0.45, 0.004], [3420, 0.7, 0.0035], [4600, 0.6, 0.003], [6900, 0.5, 0.002], [10500, 0.4, 0.002],
    ] as Mode[]).map(([frequency, amplitude, decay]): Mode => [
      frequency * (1 + 0.04 * bipolar()), amplitude * strength * (1 + 0.4 * bipolar()), decay,
    ]));
  }
  return finish(output);
}

/** A pea whistle: the pea interrupts the tone some thirty times a second. */
export function whistle(length: number): Float32Array {
  const output = new Float64Array(samplesIn(length));
  const breath = makeFilter(2800, 6, "band");
  let phase = 0;
  for (let sample = 0; sample < output.length; sample++) {
    const time = sample / SAMPLE_RATE;
    const pea = Math.sin(TWO_PI * 34 * time);
    const envelope = Math.min(1, time / 0.012) * Math.min(1, (length - time) / 0.03);
    phase += (2790 + 130 * pea) / SAMPLE_RATE;
    output[sample] = envelope * (0.72 + 0.28 * pea)
      * (Math.sin(TWO_PI * phase) + 0.12 * Math.sin(2 * TWO_PI * phase) + 0.5 * breath(bipolar()));
  }
  return finish(output);
}

/** Cuica: a rod rubbed under the skin; the note rises and falls. */
export function cuica(length: number, lowPitch: number, highPitch: number): Float32Array {
  const output = new Float64Array(samplesIn(length));
  const soften = makeFilter(highPitch * 1.8, 1.2, "low");
  let phase = 0;
  for (let sample = 0; sample < output.length; sample++) {
    const time = sample / SAMPLE_RATE;
    const position = time / length;
    phase += (lowPitch + (highPitch - lowPitch) * Math.sin(Math.PI * Math.min(1, position * 1.15)) + 4 * bipolar()) / SAMPLE_RATE;
    const cycle = phase % 1;
    const friction = (cycle < 0.35 ? cycle / 0.35 : (1 - cycle) / 0.65) * 2 - 1;
    output[sample] = soften(friction) * Math.min(1, time / 0.025) * Math.min(1, (1 - position) / 0.3);
  }
  return finish(output);
}

/** Rivets that clatter in a wooden box, ever more softly. */
export function vibraslap(): Float32Array {
  const output = new Float64Array(samplesIn(1.3));
  for (let time = 0; time < 0.95; time += 0.0205 + 0.0012 * bipolar()) {
    const strength = Math.exp(-time / 0.3);
    ringModes(output.subarray(samplesIn(time)), ([
      [990, 0.5, 0.012], [2420, 0.7, 0.01], [2580, 0.6, 0.01], [4560, 0.5, 0.007], [6300, 0.7, 0.005], [8700, 0.6, 0.004], [11500, 0.5, 0.003],
    ] as Mode[]).map(([frequency, amplitude, decay]): Mode => [frequency, amplitude * strength * (1 + 0.35 * bipolar()), decay]));
  }
  return finish(output);
}

export const triangle = (decay: number): Float32Array =>
  smallObject(
    Math.min(2.4, decay * 4.5),
    [
      [2178, -16, decay * 0.8], [4020, -18, decay], [6148, -13, decay],
      [8240, -14, decay * 0.8], [10517, -4, decay * 0.8], [12900, -12, decay * 0.6],
    ],
    { blow: -16, lowest: 3000, highest: 15000, drive: 0.3 },
  );
