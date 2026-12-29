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

test("the pick is a tick, not a small snare drum: the top stays made of notes, not of noise, after 10 ms", () => {
  // flatness of the spectrum from 1.5 to 7 kHz, 10 to 50 ms after the pluck: 1 is noise. Real bass notes give 0.05; a burst of noise gave 0.18.
  const flatness = [38, 41, 43, 45, 48].map((pitch) => {
    const sound = playPlucked(note(pitch), 1.3, { table: "pickedBass" });
    let logarithms = 0, sum = 0, count = 0;
    for (let frequency = 1500; frequency < 7000; frequency += 12) { const power = 10 ** (levelOf(sound, 4410 + 441, 1764, frequency) / 10) + 1e-14; logarithms += Math.log(power); sum += power; count++; }
    return Math.exp(logarithms / count) / (sum / count);
  }).sort((a, b) => a - b)[2];
  assert.ok(flatness < 0.05, `flatness ${flatness}`);
});
