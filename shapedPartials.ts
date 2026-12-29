/**
 * shapedPartials.ts — notes whose every partial follows its own measured curve, from the attack to silence.
 *
 * The other engines give a sound one timbre and a few envelopes. Here the table says how loud each partial is
 * at a dozen instants after the attack and a few instants after the release, so the timbre itself changes as
 * on the real instrument. A held sound is never still: two close copies of each partial beat slowly
 * (`shimmer`). The caller gives the table; none is stored here.
 *
 * Cost: one sine per partial and per side, about 10 ms per second of a note with 20 partials.
 */
export interface ShapedRow {
  pitch: number;
  level: number[][]; // [partial][instant of SHAPE_TIMES], dB; below -100 = silent
  fall: number[][]; // [partial][instant of FALL_TIMES], dB against the level at the release, 0 or less
  side?: number[]; // per partial, dB of left over right
  phase?: number[]; // per partial, radians between the two sides
}
export interface ShapedTable { rows: ShapedRow[] }
/** Seconds after the attack, and after the release. */
export const SHAPE_TIMES = [0.012, 0.03, 0.055, 0.09, 0.15, 0.25, 0.4, 0.65, 1.05, 1.7, 2.6];
export const FALL_TIMES = [0.05, 0.12, 0.25, 0.5];

export interface ShapedNote {
  start: number; dur: number; pitch: number;
  gain: number; // dB
  gesture?: { time: number; level: number }[]; // dB added over the note: how the hand shapes this one
}
export interface ShapedOptions {
  table: ShapedTable;
  shimmer?: { depth: number; rate: number }; // depth 0..1 (0.6 = about 4 dB each way), beats per second
  drift?: number; // radians the two sides wander apart
  detune?: number; // cents of random tuning per note
  seed?: number;
}

const RATE = 44100, BLOCK = 64, SILENT = -100, LONGEST_FALL = 0.89, TAU = 2 * Math.PI;

function curve(times: readonly number[], values: readonly number[], time: number): number {
  if (time <= times[0]) return values[0];
  for (let i = 1; i < times.length; i++) if (time < times[i]) return values[i - 1] + ((values[i] - values[i - 1]) * (time - times[i - 1])) / (times[i] - times[i - 1]);
  return values[times.length - 1];
}
function mix(a: number[] | undefined, b: number[] | undefined, amount: number): number[] | undefined {
  return a && b ? a.map((value, i) => value + (b[i] - value) * amount) : a ?? b;
}

/** Renders the notes in stereo. */
export function playShaped(notes: readonly ShapedNote[], seconds: number, options: ShapedOptions): [Float32Array, Float32Array] {
  const length = Math.floor(seconds * RATE), left = new Float32Array(length), right = new Float32Array(length), rows = options.table.rows;
  const { shimmer, drift = 0.35, detune = 2 } = options; let state = options.seed ?? 9;
  const random = (): number => (state = (Math.imul(state, 1664525) + 1013904223) | 0) / 2147483648; // -1..1
  for (const note of notes) {
    let i = 0; while (i < rows.length - 2 && rows[i + 1].pitch < note.pitch) i++;
    const low = rows[i], high = rows[Math.min(i + 1, rows.length - 1)];
    const between = low === high ? 0 : Math.min(1, Math.max(0, (note.pitch - low.pitch) / (high.pitch - low.pitch)));
    const base = 440 * 2 ** ((note.pitch - 69 + (detune * random()) / 100) / 12), first = Math.round(note.start * RATE), end = Math.min(length, first + Math.round((note.dur + LONGEST_FALL) * RATE));
    const gestureTimes = note.gesture?.map((point) => point.time), gestureLevels = note.gesture?.map((point) => point.level);
    for (let partial = 1; partial <= Math.max(low.level.length, high.level.length) && partial * base < 16000; partial++) {
      const level = mix(low.level[partial - 1], high.level[partial - 1], between)!, fall = mix(low.fall[partial - 1], high.fall[partial - 1], between)!;
      if (Math.max(...level) <= SILENT) continue;
      const side = (low.side?.[partial - 1] ?? 0) * (1 - between) + (high.side?.[partial - 1] ?? 0) * between, toLeft = 10 ** (side / 40), toRight = 10 ** (-side / 40);
      const apart = low.phase?.[partial - 1] ?? 0, wander = drift * random(), wanderRate = TAU * (0.35 + 0.5 * Math.abs(random())), wanderStart = Math.PI * random();
      const beat = shimmer ? TAU * shimmer.rate * (1 + 0.35 * random()) * (1 + 0.04 * partial) : 0, beatStart = Math.PI * random(), depth = shimmer?.depth ?? 0;
      const step = (TAU * partial * base) / RATE, cosine = Math.cos(step), sine = Math.sin(step), turn = Math.PI * random();
      let real = Math.cos(turn), imaginary = Math.sin(turn), loudness = 0;
      for (let block = Math.max(0, first); block < end; block += BLOCK) {
        const time = (block - first + BLOCK) / RATE, after = time - note.dur;
        let decibels = curve(SHAPE_TIMES, level, time) + note.gain; if (gestureTimes && gestureLevels) decibels += curve(gestureTimes, gestureLevels, time);
        if (after > 0) decibels += after < FALL_TIMES[0] ? (fall[0] * after) / FALL_TIMES[0] : after <= FALL_TIMES[3] ? curve(FALL_TIMES, fall, after) : fall[3] + ((fall[3] - fall[2] - 6) * (after - FALL_TIMES[3])) / (FALL_TIMES[3] - FALL_TIMES[2]);
        let target = 10 ** (decibels / 20);
        if (time < SHAPE_TIMES[0]) target *= 0.5 - 0.5 * Math.cos((Math.PI * time) / SHAPE_TIMES[0]);
        if (after > 0.6) target *= Math.max(0, (LONGEST_FALL - after) / (LONGEST_FALL - 0.6)); // a slow fall must not be cut
        if (shimmer) target *= Math.sqrt((1 + depth * depth + 2 * depth * Math.cos(beat * time + beatStart)) / (1 + depth * depth));
        const angle = apart + wander * Math.sin(wanderRate * time + wanderStart), c = Math.cos(angle), s = Math.sin(angle), slope = (target - loudness) / BLOCK, size = Math.min(BLOCK, end - block);
        for (let n = 0; n < size; n++) {
          loudness += slope; left[block + n] += toLeft * loudness * real; right[block + n] += toRight * loudness * (real * c - imaginary * s);
          const next = real * cosine - imaginary * sine; imaginary = imaginary * cosine + real * sine; real = next;
        }
        loudness = target; if (after > 0 && target < 1e-6) break;
      }
    }
  }
  return [left, right];
}
