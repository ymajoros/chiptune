import { test } from "node:test";
import assert from "node:assert/strict";
import { ANCHORS, playPlucked, rowAt, twoStageFall } from "./pluckedPartials.ts";
import { STRING_TABLES } from "./stringTables.ts";

const RATE = 44100;
const note = (pitch: number, dur = 1) => [{ start: 0.1, dur, pitch, velocity: 100 }];
/** Level in dB of one frequency over a Hann window. */
const levelOf = (samples: Float32Array, from: number, size: number, frequency: number): number => {
  let re = 0, im = 0;
  for (let i = 0; i < size; i++) { const w = samples[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)), a = (2 * Math.PI * frequency * i) / RATE; re += w * Math.cos(a); im -= w * Math.sin(a); }
  return 20 * Math.log10((4 * Math.hypot(re, im)) / size + 1e-12);
};

test("every table is complete", () => {
  for (const [name, table] of Object.entries(STRING_TABLES)) {
    assert.ok(table.rows.length >= 6, name);
    assert.equal(table.contact.length, 9, name);
    for (const row of table.rows) for (const list of [row.level, row.fall200, row.fall800, row.beat]) { assert.equal(list.length, ANCHORS.length, name); assert.ok(list.every(Number.isFinite), name); }
  }
});

test("partials come out at the level written in the table", () => {
  const sound = playPlucked(note(45, 1.5), 1.8, { table: "pickedBass", variation: 0 }), row = rowAt(STRING_TABLES.pickedBass, 45);
  const measured = [1, 2, 3, 4].map((n) => levelOf(sound, 4410, 4096, n * 110 * Math.sqrt(1 + row.stiffness * n * n)));
  for (const n of [2, 3, 4]) assert.ok(Math.abs(measured[n - 1] - measured[0] - (row.level[n - 1] - row.level[0])) < 3, `partial ${n}`);
});

test("the two falls pass through the measured points", () => {
  for (const [a, b] of [[-3, -8], [-12, -20], [-30, -45]]) {
    const { fast, slow, share } = twoStageFall(a, b), at = (t: number): number => 20 * Math.log10((1 - share) * Math.exp(fast * t) + share * Math.exp(slow * t));
    assert.ok(Math.abs(at(0.2) - a) < 2.5, `200 ms: ${at(0.2)} for ${a}`); assert.ok(Math.abs(at(0.8) - b) < 2.5, `800 ms: ${at(0.8)} for ${b}`);
  }
});

test("a stopped string falls silent without a step, and two plucks differ", () => {
  const sound = playPlucked(note(40, 0.4), 1.2, { table: "cleanGuitar" });
  assert.ok(sound.every(Number.isFinite)); assert.ok(sound.subarray(-8000).every((value) => Math.abs(value) < 1e-3));
  const end = Math.round(0.5 * RATE); let step = 0, before = 0;
  for (let i = end - 400; i < end + 8000; i++) step = Math.max(step, Math.abs(sound[i] - 2 * sound[i - 1] + sound[i - 2]));
  for (let i = end - 4400; i < end - 400; i++) before = Math.max(before, Math.abs(sound[i] - 2 * sound[i - 1] + sound[i - 2]));
  assert.ok(step < 1.5 * before);
  const twice = playPlucked([...note(40, 0.4), { start: 1.1, dur: 0.4, pitch: 40, velocity: 100 }], 2, { table: "cleanGuitar" });
  let same = 0, all = 0; for (let i = 0; i < 20000; i++) { const a = twice[4410 + i], b = twice[48510 + i]; same += (a - b) ** 2; all += a * a; }
  assert.ok(same > 0.001 * all);
});

test("the pick is a tick, not a small snare drum: between 10 and 150 ms the sound is made of notes, not of noise", () => {
  // flatness of the spectrum from 1 to 3.5 kHz, 1 being pure noise: a burst of noise gave 0.07 to 0.23, a tick stays below 0.02
  for (const pitch of [28, 33, 38, 43]) {
    const sound = playPlucked(note(pitch), 1.3, { table: "pickedBass" });
    let logarithms = 0, sum = 0, count = 0;
    for (let frequency = 1000; frequency < 3500; frequency += 5) { const power = 10 ** (levelOf(sound, 4410 + 441, 6000, frequency) / 10) + 1e-14; logarithms += Math.log(power); sum += power; count++; }
    const flatness = Math.exp(logarithms / count) / (sum / count); assert.ok(flatness < 0.03, `pitch ${pitch}: flatness ${flatness}`);
  }
});

/** Sharpest corner of the wave between two samples, against the peak of the sound. */
const corner = (sound: Float32Array, from: number, to: number): number => {
  let peak = 0, sharp = 0;
  for (const value of sound) peak = Math.max(peak, Math.abs(value));
  for (let i = from; i < to; i++) sharp = Math.max(sharp, Math.abs(sound[i] - 2 * sound[i - 1] + sound[i - 2]));
  return sharp / peak;
};

test("a soft attack takes the click away from the start of a note and leaves the note itself alone", () => {
  const hard = playPlucked(note(33), 1.3, { table: "pickedBass", attack: 0, contact: 0 }), soft = playPlucked(note(33), 1.3, { table: "pickedBass" });
  assert.ok(corner(soft, 4400, 4500) < 0.5 * corner(hard, 4400, 4500));
  assert.ok(Math.abs(levelOf(soft, 12000, 8192, 55) - levelOf(hard, 12000, 8192, 55)) < 0.5);
});

test("a note slides to another pitch and follows the hand in loudness", () => {
  const slid = playPlucked([{ ...note(45)[0], glide: [[0.1, 0], [0.2, 3]], swell: [[0.4, 0], [0.5, -12]] }], 1.3, { table: "pickedBass" }), plain = playPlucked(note(48), 1.3, { table: "pickedBass" });
  const low = 110, high = 110 * 2 ** (3 / 12), at = Math.round(0.35 * RATE);
  assert.ok(levelOf(slid, at, 8192, high) > levelOf(slid, at, 8192, low) + 20);
  const fallen = (sound: Float32Array): number => levelOf(sound, Math.round(0.65 * RATE), 8192, high) - levelOf(sound, Math.round(0.3 * RATE), 8192, high);
  assert.ok(Math.abs(fallen(slid) - fallen(plain) + 12) < 3, `${fallen(slid)} ${fallen(plain)}`);
});

test("the pick is as soft as the note: a quiet swell quiets the tick too", () => {
  const plain = playPlucked(note(45), 1.3, { table: "pickedBass" }), soft = playPlucked([{ ...note(45)[0], swell: [[0, -20]] }], 1.3, { table: "pickedBass" });
  for (let i = 4410; i < 4850; i++) assert.ok(Math.abs(soft[i] * 10 - plain[i]) < 1e-3);
});

test("one pluck can colour a single partial without touching the others", () => {
  const plain = playPlucked(note(45), 1.3, { table: "pickedBass", variation: 0 }), coloured = playPlucked([{ ...note(45)[0], colour: [[], [], [[0.2, 0], [0.4, 12]]] }], 1.3, { table: "pickedBass", variation: 0 });
  const change = (from: number, partial: number): number => levelOf(coloured, from, 4096, partial * 110) - levelOf(plain, from, 4096, partial * 110);
  assert.ok(Math.abs(change(6000, 3)) < 1); assert.ok(Math.abs(change(28000, 3) - 12) < 1); assert.ok(Math.abs(change(28000, 2)) < 0.5);
});

test("the edge of a pick adds brief highs tuned to the string, the same at every pluck", () => {
  const two = [note(52)[0], { ...note(52)[0], start: 1.1, dur: 0.9 }], options = { table: "cleanGuitar" as const, variation: 0, contact: -200 };
  const plain = playPlucked(two, 2.2, options), picked = playPlucked(two, 2.2, { ...options, edge: -6 }), added = picked.map((v, i) => v - plain[i]);
  const stiffness = rowAt(STRING_TABLES.cleanGuitar, 52).stiffness, f0 = 440 * 2 ** (-17 / 12), place = (n: number): number => n * f0 * Math.sqrt(1 + stiffness * n * n);
  assert.ok(levelOf(added, 4410, 2048, place(16)) > levelOf(added, 4410, 2048, (place(16) + place(17)) / 2) + 12); // on a partial, not between two
  assert.ok(levelOf(added, 4410, 2048, place(16)) > levelOf(added, 4410 + 4410, 2048, place(16)) + 8); // gone in a tenth of a second
  assert.ok(levelOf(added, 4410, 2048, 5 * f0) < levelOf(added, 4410, 2048, place(16)) - 30); // the body of the note is untouched
  for (let i = 0; i < 6000; i++) assert.ok(Math.abs(added[4410 + i] - added[48510 + i]) < 1e-5);
});

test("a note that carries its own colour does not tremble", () => {
  const own = [{ ...note(52)[0], colour: [[[0, 0]]] as [number, number][][] }];
  assert.deepEqual(playPlucked(own, 1.3, { table: "cleanGuitar" }), playPlucked(own, 1.3, { table: "cleanGuitar", variation: 0 }));
});
