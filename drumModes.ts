/**
 * drumModes.ts — the physics the drum kit (drumKit.ts) is built from.
 *
 * A drum or a cymbal is a large number of resonances ("modes") set off together
 * by one blow. Its timbre lies in how many there are, how they are balanced, and
 * how fast each one dies. Everything here either makes a list of modes or turns
 * one into sound.
 */

export const SAMPLE_RATE = 44100;
const TWO_PI = 2 * Math.PI;

/** One resonance: frequency (Hz), amplitude, decay time constant (seconds). */
export type Mode = [frequency: number, amplitude: number, decay: number];
/** A curve over frequency, as [Hz, value] points; read on a logarithmic axis. */
export type Curve = [frequency: number, value: number][];

// ---- randomness: every draw goes through `random`, so a strike can be replayed ----

let random: () => number = () => Math.random();

/** Repeatable random sequence (mulberry32). */
export function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Run `action` with a fixed random sequence, or the ordinary one without a seed. */
export function withSeed<Result>(seed: number | undefined, action: () => Result): Result {
  const previous = random;
  if (seed !== undefined) random = seededRandom(seed);
  try {
    return action();
  } finally {
    random = previous;
  }
}

/** Uniform in 0..1. */
export const uniform = (): number => random();
/** Uniform in -1..1. */
export const bipolar = (): number => random() * 2 - 1;
const gaussianFrom = (source: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - source())) * Math.cos(TWO_PI * source());
/** Normal distribution, mean 0, deviation 1. */
export const gaussian = (): number => gaussianFrom(random);

// ---- small helpers ----

export const decibels = (value: number): number => 10 ** (value / 20);
export const samplesIn = (seconds: number): number => Math.floor(seconds * SAMPLE_RATE);
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export function readCurve(curve: Curve, frequency: number): number {
  let index = 1;
  while (index < curve.length - 1 && frequency > curve[index][0]) index++;
  const [lowFrequency, lowValue] = curve[index - 1];
  const [highFrequency, highValue] = curve[index];
  const position = clamp(Math.log(frequency / lowFrequency) / Math.log(highFrequency / lowFrequency), 0, 1);
  return lowValue + (highValue - lowValue) * position;
}

/** Second-order state-variable filter. */
export function makeFilter(frequency: number, quality: number, type: "low" | "band" | "high"): (input: number) => number {
  const gain = Math.tan((Math.PI * Math.min(frequency, SAMPLE_RATE * 0.45)) / SAMPLE_RATE);
  const damping = 1 / quality;
  const scale = 1 / (1 + gain * (gain + damping));
  let state1 = 0;
  let state2 = 0;
  return (input) => {
    const difference = input - state2;
    const band = scale * (state1 + gain * difference);
    const low = state2 + gain * band;
    state1 = 2 * band - state1;
    state2 = 2 * low - state2;
    if (type === "low") return low;
    return type === "band" ? damping * band : input - damping * band - low;
  };
}

// ---- modes into sound ----

/** Above this many slow modes, summing them as spectra beats summing them as sines. */
const FEW_SLOW_MODES = 24;
const SLOW_DECAY = 0.05; // seconds
/** A mode is stopped after this many time constants, 61 dB down. */
const AUDIBLE_TIME_CONSTANTS = 7;
const HIGHEST_FREQUENCY = SAMPLE_RATE * 0.47;

/** Add `modes` to `output`, all starting from zero at the blow. */
export function ringModes(output: Float64Array, modes: Mode[]): void {
  const slow = modes.filter((mode) => mode[2] > SLOW_DECAY);
  if (slow.length > FEW_SLOW_MODES) {
    ringManySlowModes(output, slow);
    modes = modes.filter((mode) => mode[2] <= SLOW_DECAY);
  }
  // similar decays together, so that the four modes of a group stop at about the same time
  const sorted = modes.filter((mode) => mode[0] < HIGHEST_FREQUENCY).sort((left, right) => left[2] - right[2]);
  while (sorted.length % 4) sorted.unshift([100, 0, 1e-4]);
  for (let first = 0; first < sorted.length; first += 4) ringFourModes(output, sorted.slice(first, first + 4));
}

/**
 * Four decaying sines, each a two-multiply recurrence. They run together because
 * a lone recurrence spends most of its time waiting for its own previous sample.
 */
function ringFourModes(output: Float64Array, modes: Mode[]): void {
  const feedback1 = [0, 0, 0, 0];
  const feedback2 = [0, 0, 0, 0];
  const start = [0, 0, 0, 0];
  modes.forEach(([frequency, amplitude, decay], index) => {
    const angle = (TWO_PI * frequency) / SAMPLE_RATE;
    const radius = Math.exp(-1 / (decay * SAMPLE_RATE));
    feedback1[index] = 2 * radius * Math.cos(angle);
    feedback2[index] = radius * radius;
    start[index] = amplitude * radius * Math.sin(angle);
  });
  const [a1, b1, c1, d1] = feedback1;
  const [a2, b2, c2, d2] = feedback2;
  let [a, b, c, d] = start;
  let previousA = 0, previousB = 0, previousC = 0, previousD = 0;
  const end = Math.min(output.length, Math.ceil(modes[3][2] * AUDIBLE_TIME_CONSTANTS * SAMPLE_RATE));
  for (let sample = 1; sample < end; sample++) {
    output[sample] += a + b + c + d;
    const nextA = a1 * a - a2 * previousA;
    const nextB = b1 * b - b2 * previousB;
    const nextC = c1 * c - c2 * previousC;
    const nextD = d1 * d - d2 * previousD;
    previousA = a; previousB = b; previousC = c; previousD = d;
    a = nextA; b = nextB; c = nextC; d = nextD;
  }
}

/** In-place inverse Fourier transform; the length is a power of two. */
function inverseFourier(real: Float64Array, imaginary: Float64Array, cosines: Float64Array, sines: Float64Array): void {
  const size = real.length;
  for (let index = 1, reversed = 0; index < size; index++) {
    let bit = size >> 1;
    for (; reversed & bit; bit >>= 1) reversed ^= bit;
    reversed ^= bit;
    if (index < reversed) {
      let swapped = real[index]; real[index] = real[reversed]; real[reversed] = swapped;
      swapped = imaginary[index]; imaginary[index] = imaginary[reversed]; imaginary[reversed] = swapped;
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const half = length >> 1;
    const step = size / length;
    for (let offset = 0; offset < half; offset++) {
      const cosine = cosines[offset * step];
      const sine = sines[offset * step];
      for (let even = offset; even < size; even += length) {
        const odd = even + half;
        const x = real[odd] * cosine - imaginary[odd] * sine;
        const y = real[odd] * sine + imaginary[odd] * cosine;
        real[odd] = real[even] - x;
        imaginary[odd] = imaginary[even] - y;
        real[even] += x;
        imaginary[even] += y;
      }
    }
  }
}

const FRAME = 1024;
const HOP = FRAME / 2;
/** A windowed sine fills only this many bins of a frame's spectrum. */
const LOBE_BINS = 11;
const LOBE_STEPS = 64; // table entries per bin

/** Spectrum of a Hann window, from -6 to +6 bins. */
const HANN_LOBE = (() => {
  const sinc = (x: number) => (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  return Float64Array.from({ length: 12 * LOBE_STEPS + 2 }, (_, index) => {
    const bin = index / LOBE_STEPS - 6;
    return 0.25 * sinc(bin) + 0.125 * (sinc(bin - 1) + sinc(bin + 1));
  });
})();
const COSINES = Float64Array.from({ length: HOP }, (_, index) => Math.cos((TWO_PI * index) / FRAME));
const SINES = Float64Array.from({ length: HOP }, (_, index) => Math.sin((TWO_PI * index) / FRAME));

/**
 * Same result as summing the sines, for the hundreds of slow modes of a cymbal:
 * in overlapping Hann frames each mode writes eleven spectrum bins instead of 512
 * samples, about ten times cheaper. Two frames share each transform, one in the
 * real part and one in the imaginary part.
 */
function ringManySlowModes(output: Float64Array, allModes: Mode[]): void {
  const modes = allModes.filter((mode) => mode[0] < HIGHEST_FREQUENCY);
  const count = modes.length;
  const length = output.length;
  const real = new Float64Array(FRAME);
  const imaginary = new Float64Array(FRAME);
  const bins = new Float64Array(count);
  const phasorReal = new Float64Array(count);
  const phasorImaginary = new Float64Array(count);
  const turnReal = new Float64Array(count); // rotation and decay over one hop
  const turnImaginary = new Float64Array(count);
  const silentAt = new Float64Array(count);
  modes.forEach(([frequency, amplitude, decay], index) => {
    const angle = (TWO_PI * frequency) / SAMPLE_RATE;
    const loss = Math.exp(-HOP / (decay * SAMPLE_RATE));
    bins[index] = (frequency * FRAME) / SAMPLE_RATE;
    phasorImaginary[index] = -amplitude; // a sine: starts from zero
    turnReal[index] = loss * Math.cos(angle * HOP);
    turnImaginary[index] = loss * Math.sin(angle * HOP);
    silentAt[index] = decay * AUDIBLE_TIME_CONSTANTS * SAMPLE_RATE;
  });

  for (let time = 0; time < length + HOP; time += 2 * HOP) {
    real.fill(0);
    imaginary.fill(0);
    for (let index = 0; index < count; index++) {
      if (time > silentAt[index]) continue;
      const x1 = phasorReal[index];
      const y1 = phasorImaginary[index];
      const x2 = x1 * turnReal[index] - y1 * turnImaginary[index];
      const y2 = x1 * turnImaginary[index] + y1 * turnReal[index];
      phasorReal[index] = x2 * turnReal[index] - y2 * turnImaginary[index];
      phasorImaginary[index] = x2 * turnImaginary[index] + y2 * turnReal[index];

      const firstBin = Math.ceil(bins[index] - 5);
      const position = (firstBin - bins[index] + 6) * LOBE_STEPS;
      const entry = position | 0;
      const fraction = position - entry;
      for (let offset = 0; offset < LOBE_BINS; offset++) {
        const bin = firstBin + offset;
        const at = entry + offset * LOBE_STEPS;
        let weight = HANN_LOBE[at] + (HANN_LOBE[at + 1] - HANN_LOBE[at]) * fraction;
        if (bin & 1) weight = -weight; // the window is centred on the frame
        const positive = bin & (FRAME - 1);
        const negative = -bin & (FRAME - 1);
        real[positive] += weight * (x1 - y2);
        imaginary[positive] += weight * (y1 + x2);
        real[negative] += weight * (x1 + y2);
        imaginary[negative] += weight * (x2 - y1);
      }
    }
    inverseFourier(real, imaginary, COSINES, SINES);
    for (let index = 0; index < FRAME; index++) {
      const first = time - HOP + index;
      const second = first + HOP;
      if (first >= 0 && first < length) output[first] += real[index];
      if (second >= 0 && second < length) output[second] += imaginary[index];
    }
  }
}

// ---- lists of modes ----

export interface ModeCloud {
  /** Identifies the instrument: its resonances stay put from one strike to the next. */
  instrument: number;
  count: number;
  lowest: number; // Hz
  highest: number; // Hz
  /** 1 = evenly spread per octave, 0 = evenly spread in Hz, as on a flat plate. */
  perOctave?: number;
  level: Curve; // dB per octave
  decay: Curve; // seconds
  boost?: number; // dB
}

/** A crowd of modes: which ones exist belongs to the instrument, how loud each is partly to the blow. */
export function modeCloud({ instrument, count, lowest, highest, perOctave = 0.5, level, decay, boost = 0 }: ModeCloud): Mode[] {
  const placement = seededRandom(instrument);
  const character = seededRandom(instrument + 1000);
  const frequencyAt = (position: number) =>
    perOctave * lowest * (highest / lowest) ** position + (1 - perOctave) * (lowest + (highest - lowest) * position);
  return Array.from({ length: count }, (_, index): Mode => {
    const frequency = frequencyAt((index + placement()) / count);
    const octaves = Math.log2(frequencyAt((index + 1) / count) / frequencyAt(index / count));
    const ownDecay = 0.6 + 0.8 * placement();
    const ownLevel = gaussianFrom(character);
    const amplitude = decibels(readCurve(level, frequency) + boost) * Math.sqrt(2 * octaves) * (0.8 * ownLevel + 0.6 * gaussian());
    return [frequency, amplitude, readCurve(decay, frequency) * ownDecay];
  });
}

/** Named modes as [ratio to `fundamental`, dB, decay]; where the blow lands shifts each one slightly. */
export function nearModes(fundamental: number, modes: [ratio: number, level: number, decay: number][]): Mode[] {
  return modes.map(([ratio, level, decay]): Mode => [
    fundamental * ratio * (1 + 0.003 * bipolar()),
    decibels(level + 1.6 * bipolar()),
    decay,
  ]);
}

// ---- shaping ----

/** A skin tightens when struck: the sound starts `rise` sharp and settles back within `settle` seconds. */
export function bendDown(input: Float64Array, rise: number, settle: number): Float32Array {
  const length = input.length;
  const output = new Float32Array(length);
  const decay = Math.exp(-1 / (settle * SAMPLE_RATE));
  let extra = rise;
  let position = 0;
  for (let sample = 0; sample < length; sample++) {
    const index = position | 0;
    if (index >= length - 1) break;
    output[sample] = input[index] + (input[index + 1] - input[index]) * (position - index);
    position += 1 + extra;
    extra *= decay;
  }
  return output;
}

export function peakOf(samples: ArrayLike<number>): number {
  let peak = 1e-9;
  for (let index = 0; index < samples.length; index++) peak = Math.max(peak, Math.abs(samples[index]));
  return peak;
}

/** Round off the tip of a blow, like pushed tape: more body for the same peak. Works in place. */
export function saturate<Samples extends Float32Array | Float64Array>(samples: Samples, drive: number): Samples {
  const gain = drive / peakOf(samples);
  const makeup = 1 / Math.tanh(drive);
  for (let index = 0; index < samples.length; index++) samples[index] = makeup * Math.tanh(samples[index] * gain);
  return samples;
}

/** Finished strike: single precision, with the last 9 ms faded to silence. */
export function finish(samples: ArrayLike<number>): Float32Array {
  const output = Float32Array.from(samples);
  const fade = Math.min(400, output.length);
  for (let index = 0; index < fade; index++) output[output.length - 1 - index] *= index / fade;
  return output;
}

/** Perceived level in dB: BS.1770 K-weighting, loudest 200 ms. */
export function perceivedLevel(samples: Float32Array): number {
  const biquad = (forward: number[], back: number[]) => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (input: number) => {
      const output = forward[0] * input + forward[1] * x1 + forward[2] * x2 - back[0] * y1 - back[1] * y2;
      x2 = x1; x1 = input; y2 = y1; y1 = output;
      return output;
    };
  };
  const shelfK = Math.tan((Math.PI * 1681.97) / SAMPLE_RATE);
  const shelfQ = 0.70718, shelfHigh = 1.58486, shelfBand = 1.25872;
  const shelfScale = 1 + shelfK / shelfQ + shelfK * shelfK;
  const shelf = biquad(
    [
      (shelfHigh + (shelfBand * shelfK) / shelfQ + shelfK * shelfK) / shelfScale,
      (2 * (shelfK * shelfK - shelfHigh)) / shelfScale,
      (shelfHigh - (shelfBand * shelfK) / shelfQ + shelfK * shelfK) / shelfScale,
    ],
    [(2 * (shelfK * shelfK - 1)) / shelfScale, (1 - shelfK / shelfQ + shelfK * shelfK) / shelfScale],
  );
  const highPassK = Math.tan((Math.PI * 38.135) / SAMPLE_RATE);
  const highPassQ = 0.50033;
  const highPassScale = 1 + highPassK / highPassQ + highPassK * highPassK;
  const highPass = biquad(
    [1, -2, 1],
    [(2 * (highPassK * highPassK - 1)) / highPassScale, (1 - highPassK / highPassQ + highPassK * highPassK) / highPassScale],
  );
  const slice = samplesIn(0.02);
  const energies: number[] = [];
  for (let start = 0; start < samples.length; start += slice) {
    let energy = 0;
    for (let index = start; index < start + slice && index < samples.length; index++) energy += highPass(shelf(samples[index])) ** 2;
    energies.push(energy);
  }
  let loudest = 0;
  for (let first = 0; first < energies.length; first++) {
    let energy = 0;
    for (let index = first; index < first + 10 && index < energies.length; index++) energy += energies[index];
    loudest = Math.max(loudest, energy);
  }
  return 10 * Math.log10(loudest / samplesIn(0.2) + 1e-12);
}
