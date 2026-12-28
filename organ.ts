/**
 * Electric organs. A key is a switch: the note is there at once, at full level
 * however it is struck, and nothing moves until it is let go. All the keys share
 * the same generators, which never stop turning, so notes that have a pitch in
 * common add up instead of beating.
 *
 * "tonewheel": one sine per drawbar, taken from 91 wheels. Each key closes nine
 * contacts that do not touch at quite the same moment: that is the click.
 * "transistor": square waves divided octave by octave, through one fixed filter.
 */
export interface OrganNote { start: number; dur: number; pitch: number }
export interface OrganSettings {
  model?: "tonewheel" | "transistor";
  /** Tonewheel: 0..8 for 16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1'. Transistor: 0..8 for 16', 8', 4', 2'. */
  drawbars?: number[];
  /** Level of the short extra harmonic at the start of a detached note (tonewheel), 0 for none. */
  percussion?: number;
  /** Transistor: where the fixed filter starts to dull the squares, Hz. */
  cutoff?: number;
  seed?: number;
}

const SAMPLE_RATE = 44100;
const TABLE_SIZE = 4096;
const SINE = Float32Array.from({ length: TABLE_SIZE }, (_, index) => Math.sin((2 * Math.PI * index) / TABLE_SIZE));
const LOWEST_WHEEL = 24;
const HIGHEST_WHEEL = LOWEST_WHEEL + 90;
/** Semitones from the 8' pitch for each drawbar. */
const TONEWHEEL_STOPS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const TRANSISTOR_STOPS = [-12, 0, 12, 24];

const pitchToFrequency = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
/** Each drawbar step is worth about 3 dB. */
const drawbarGain = (position: number): number => (position <= 0 ? 0 : 10 ** ((3 * (position - 8)) / 20));
/** Wheels stop at the top of the generator: higher ones borrow the octave below. */
function foldIntoGenerator(pitch: number): number {
  while (pitch > HIGHEST_WHEEL) pitch -= 12;
  while (pitch < LOWEST_WHEEL) pitch += 12;
  return pitch;
}

export function playOrgan(notes: OrganNote[], seconds: number, settings: OrganSettings = {}): Float32Array {
  const { model = "tonewheel", percussion = 0, cutoff = 1300, seed = 1 } = settings;
  const drawbars = settings.drawbars ?? (model === "tonewheel" ? [8, 8, 8, 0, 0, 0, 0, 0, 0] : [5, 8, 6, 0]);
  const output = new Float32Array(Math.floor(seconds * SAMPLE_RATE));
  let state = seed * 7919 + 13;
  const uniform = (): number => ((state = (Math.imul(state, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;

  /** One generator, heard while the contact is closed. Its phase only depends on the clock. */
  const connect = (frequency: number, gain: number, from: number, to: number, fall = 0): void => {
    if (gain < 1e-5 || frequency > 16000) return;
    const step = (frequency * TABLE_SIZE) / SAMPLE_RATE;
    const begin = Math.max(0, Math.round(from * SAMPLE_RATE));
    const end = Math.min(output.length, Math.round(to * SAMPLE_RATE));
    let phase = (begin * step + frequency * 977) % TABLE_SIZE;
    const edge = 14; // samples: a contact, not a fade
    const loss = fall ? Math.exp(-1 / (fall * SAMPLE_RATE)) : 1;
    let level = gain;
    for (let sample = begin; sample < end; sample++, level *= loss) {
      const gate = Math.min(1, (sample - begin) / edge, (end - sample) / (edge * 3));
      output[sample] += gate * level * SINE[phase & (TABLE_SIZE - 1)];
      phase += step;
      if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
    }
  };

  const ordered = [...notes].sort((left, right) => left.start - right.start);
  let heldUntil = -1;
  let lastStart = -1;
  for (const note of ordered) {
    const end = note.start + note.dur;
    const detached = note.start > heldUntil - 0.005 || note.start - lastStart < 0.03;
    if (model === "tonewheel") {
      TONEWHEEL_STOPS.forEach((interval, index) => {
        const gain = 0.16 * drawbarGain(drawbars[index] ?? 0);
        if (!gain) return;
        const wheel = foldIntoGenerator(note.pitch + interval);
        const closes = note.start + 0.004 * uniform();
        const opens = end + 0.004 * uniform();
        connect(pitchToFrequency(wheel), gain, closes, opens);
        // the pickups also hear the wheels next door
        connect(pitchToFrequency(wheel + 12), gain * 0.012, closes, opens);
        connect(pitchToFrequency(wheel - 1), gain * 0.006, closes, opens);
        // the contact bounces before it settles
        const bounce = closes - 0.0015 - 0.002 * uniform();
        connect(pitchToFrequency(foldIntoGenerator(wheel + 24)), gain * 0.35, bounce, bounce + 0.0022);
      });
      if (percussion && detached) connect(pitchToFrequency(foldIntoGenerator(note.pitch + 19)), 0.16 * percussion, note.start, end, 0.13);
    } else {
      TRANSISTOR_STOPS.forEach((interval, index) => {
        const gain = 0.13 * drawbarGain(drawbars[index] ?? 0);
        const base = pitchToFrequency(note.pitch + interval);
        for (let harmonic = 1; gain && harmonic * base < 12000; harmonic += 2) {
          const frequency = harmonic * base;
          connect(frequency, (gain / harmonic) / (1 + (frequency / cutoff) ** 2) ** 0.75, note.start, end);
        }
      });
    }
    heldUntil = Math.max(heldUntil, end);
    lastStart = note.start;
  }
  return output;
}

const readAt = (samples: Float32Array, position: number): number => {
  if (position < 0) return 0;
  const index = Math.floor(position);
  const fraction = position - index;
  return (samples[index] ?? 0) * (1 - fraction) + (samples[index + 1] ?? 0) * fraction;
};

/** The organ's own vibrato, mixed with the straight sound to make its chorus. */
export function scannerChorus(input: Float32Array, { depth = 0.55, rate = 6.9, mix = 0.5 } = {}): Float32Array {
  return input.map((sample, index) => {
    const delay = (0.1 + depth * (0.5 - 0.5 * Math.cos((2 * Math.PI * rate * index) / SAMPLE_RATE))) * 0.001 * SAMPLE_RATE;
    return (1 - mix) * sample + mix * readAt(input, index - delay);
  });
}

/** A horn and a drum turning in a cabinet, heard by two microphones. `speed`: 0 slow, 1 fast. */
export function rotarySpeaker(input: Float32Array, { speed = 0, drive = 0.5 } = {}): [left: Float32Array, right: Float32Array] {
  const count = input.length;
  const low = new Float32Array(count), high = new Float32Array(count);
  const crossover = 1 - Math.exp((-2 * Math.PI * 800) / SAMPLE_RATE);
  const cabinet = 1 - Math.exp((-2 * Math.PI * 5200) / SAMPLE_RATE);
  let first = 0, second = 0, dull = 0;
  for (let index = 0; index < count; index++) {
    const driven = drive ? Math.tanh(input[index] * (1 + 2 * drive)) / (1 + drive) : input[index];
    first += crossover * (driven - first);
    second += crossover * (first - second);
    low[index] = second;
    dull += cabinet * (driven - second - dull);
    high[index] = dull;
  }
  const hornRate = 0.8 + 5.9 * speed, drumRate = 0.67 + 5.1 * speed;
  const side = (angle: number): Float32Array => Float32Array.from({ length: count }, (_, index) => {
    const horn = Math.cos((2 * Math.PI * hornRate * index) / SAMPLE_RATE + angle);
    const drum = Math.cos((-2 * Math.PI * drumRate * index) / SAMPLE_RATE + angle);
    return readAt(high, index - 22 + 18 * horn) * (0.75 + 0.25 * horn) + readAt(low, index - 22 + 5 * drum) * (0.92 + 0.08 * drum);
  });
  return [side(0), side(Math.PI * 0.6)];
}
