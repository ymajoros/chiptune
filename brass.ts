/**
 * Brass and saxophone. What makes brass sound like brass is that the harder it
 * is blown, the more high harmonics appear: each note opens and closes with its
 * loudness. Lips also slide up into the note, breathe, and never hold a pitch
 * perfectly; two players are never together.
 */
export type BrassKind = "trumpet" | "trombone" | "saxophone";
export interface BrassNote { start: number; dur: number; pitch: number; velocity: number }

interface Instrument {
  attack: number; // seconds
  soft: number; // harmonic slope (power of the harmonic number) when quiet
  loud: number; // and when loud
  resonances: [frequency: number, width: number, gain: number][]; // bell, mouthpiece, body; width in octaves
  breath: number;
  scoop: number; // cents below the note at the start
  evenLoss: number; // how much the even harmonics are weakened
}

const INSTRUMENTS: Record<BrassKind, Instrument> = {
  trumpet: { attack: 0.022, soft: 2.6, loud: 0.75, resonances: [[1250, 0.9, 1.6], [2600, 0.7, 0.8]], breath: 0.012, scoop: 45, evenLoss: 0 },
  trombone: { attack: 0.034, soft: 2.8, loud: 0.95, resonances: [[620, 0.9, 1.5], [1500, 0.8, 0.6]], breath: 0.012, scoop: 60, evenLoss: 0 },
  saxophone: { attack: 0.028, soft: 2.1, loud: 1.0, resonances: [[650, 0.6, 1.4], [1450, 0.5, 1.1], [3100, 0.6, 0.7]], breath: 0.035, scoop: 70, evenLoss: 0.25 },
};

const SAMPLE_RATE = 44100;
const TABLE = Float32Array.from({ length: 4097 }, (_, index) => Math.sin((2 * Math.PI * index) / 4096));
const BLOCK = 32;

/** One player, one line. */
export function playBrass(notes: BrassNote[], seconds: number, kind: BrassKind, { seed = 1, detune = 0, late = 0 } = {}): Float32Array {
  const instrument = INSTRUMENTS[kind];
  const output = new Float32Array(Math.floor(seconds * SAMPLE_RATE));
  let state = seed * 7919;
  const random = (): number => ((state = (Math.imul(state, 1664525) + 1013904223) | 0) / 2147483648);
  for (const note of notes) {
    const force = note.velocity / 127;
    const frequency = 440 * 2 ** ((note.pitch - 69 + (detune + 4 * random()) / 100) / 12);
    const count = Math.min(36, Math.floor(15000 / frequency));
    const release = 0.045;
    const attack = instrument.attack * (1.35 - 0.5 * force) * (1 + 0.2 * random());
    const length = Math.floor((note.dur + 4 * release) * SAMPLE_RATE);
    const begin = Math.round((note.start + late + 0.006 * random()) * SAMPLE_RATE);
    const colour = Array.from({ length: count }, (_, index) => {
      const harmonic = index + 1;
      const resonance = instrument.resonances.reduce((sum, [centre, width, gain]) => sum + gain * Math.exp(-((Math.log2((harmonic * frequency) / centre) / width) ** 2)), 0.45);
      return resonance * (harmonic % 2 === 0 ? 1 - instrument.evenLoss : 1);
    });
    const gains = new Float64Array(count), targets = new Float64Array(count);
    const offsets = Array.from({ length: count }, () => 4096 * Math.abs(random()));
    const scoop = instrument.scoop * (0.7 + 0.5 * random());
    let phase = 0, level = 0, waver = 0, noiseBand = 0, noiseLow = 0;
    for (let sample = 0; sample < length; sample += BLOCK) {
      const time = sample / SAMPLE_RATE;
      const held = time < note.dur;
      const target = held ? (time < attack * 2.5 ? 1 : 0.8 + 0.2 * Math.exp(-(time - attack * 2.5) / 0.12)) : 0;
      level += (target - level) * (1 - Math.exp(-BLOCK / SAMPLE_RATE / (held ? attack * 0.45 : release)));
      waver += 0.02 * (random() - waver);
      const vibrato = Math.min(1, Math.max(0, (time - 0.25) / 0.3)) * 11 * Math.sin(2 * Math.PI * 5.2 * time);
      const cents = -scoop * Math.exp(-time / 0.022) + 35 * waver + vibrato;
      const step = (4096 * frequency * 2 ** (cents / 1200)) / SAMPLE_RATE;
      // brightness follows how hard it is blown, a little ahead of the loudness
      const blow = Math.min(1, level * (0.35 + 0.75 * force) * (1 + 0.5 * waver));
      const slope = instrument.soft + (instrument.loud - instrument.soft) * blow;
      let power = 0;
      for (let index = 0; index < count; index++) {
        targets[index] = colour[index] * (index + 1) ** -slope;
        power += targets[index] ** 2;
      }
      const scale = (level * force ** 1.2) / Math.sqrt(power);
      const breath = instrument.breath * level * (1 + 5 * Math.exp(-time / 0.03));
      for (let inner = 0; inner < BLOCK; inner++) {
        const at = begin + sample + inner;
        phase += step;
        if (at < 0 || at >= output.length) continue;
        let sum = 0;
        for (let index = 0; index < count; index++) {
          gains[index] += (targets[index] * scale - gains[index]) * 0.06;
          sum += gains[index] * TABLE[((index + 1) * phase + offsets[index]) & 4095];
        }
        noiseBand += 0.25 * (random() - noiseBand);
        noiseLow += 0.05 * (noiseBand - noiseLow);
        output[at] += 0.35 * sum + breath * force * (noiseBand - noiseLow);
      }
    }
  }
  return output;
}

/** Several players on the same line, each a little out of tune and out of time. */
export function playSection(notes: BrassNote[], seconds: number, players: { kind: BrassKind; octave?: number; gain?: number }[]): Float32Array {
  const output = new Float32Array(Math.floor(seconds * SAMPLE_RATE));
  players.forEach(({ kind, octave = 0, gain = 1 }, index) => {
    const own = notes.map((note) => ({ ...note, pitch: note.pitch + 12 * octave }));
    const sound = playBrass(own, seconds, kind, { seed: index + 3, detune: index % 2 ? 7 : -5, late: 0.004 * index });
    for (let sample = 0; sample < output.length; sample++) output[sample] += gain * sound[sample];
  });
  return output;
}
