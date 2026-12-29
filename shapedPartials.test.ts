import { test } from "node:test";
import assert from "node:assert/strict";
import { FALL_TIMES, SHAPE_TIMES, playShaped } from "./shapedPartials.ts";
import type { ShapedTable } from "./shapedPartials.ts";

const RATE = 44100;
/** The first partial holds; the second is loud at the attack and dies in half a second. */
const table: ShapedTable = { rows: [60, 72].map((pitch) => ({ pitch, level: [SHAPE_TIMES.map(() => -20), SHAPE_TIMES.map((time) => -12 - 80 * time)], fall: [FALL_TIMES.map((time) => -40 * time), FALL_TIMES.map((time) => -80 * time)] })) };
const note = { start: 0.1, dur: 1.5, pitch: 69, gain: 0 };
const level = (samples: Float32Array, frequency: number, at: number): number => {
  let real = 0, imaginary = 0; const size = 4096, from = Math.round(at * RATE) - size / 2;
  for (let i = 0; i < size; i++) { const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size), angle = (2 * Math.PI * frequency * i) / RATE; real += window * samples[from + i] * Math.cos(angle); imaginary += window * samples[from + i] * Math.sin(angle); }
  return 20 * Math.log10((4 * Math.hypot(real, imaginary)) / size + 1e-9);
};

test("each partial follows its own curve in time", () => {
  const [left] = playShaped([note], 3, { table, detune: 0 });
  assert.ok(Math.abs(level(left, 440, 0.35) + 20) < 1); assert.ok(Math.abs(level(left, 440, 1.3) + 20) < 1);
  assert.ok(level(left, 880, 0.18) > level(left, 440, 0.18)); assert.ok(level(left, 880, 0.8) < -50);
});

test("a gesture bends the whole note", () => {
  const [left] = playShaped([{ ...note, gesture: [{ time: 0.2, level: 0 }, { time: 1.2, level: 12 }] }], 3, { table, detune: 0 });
  assert.ok(Math.abs(level(left, 440, 1.35) - level(left, 440, 0.25) - 12) < 1.5);
});

test("a held sound shimmers when asked, and stays still otherwise", () => {
  const swing = (shimmer?: { depth: number; rate: number }): number => { const [left] = playShaped([note], 3, { table, detune: 0, shimmer }), levels = Array.from({ length: 20 }, (_, i) => level(left, 440, 0.4 + 0.055 * i)); return Math.max(...levels) - Math.min(...levels); };
  assert.ok(swing() < 0.5); assert.ok(swing({ depth: 0.6, rate: 1.8 }) > 5);
});

test("no step at the start, no cut at the end, whatever the table says", () => {
  for (const side of playShaped([note], 3, { table })) {
    let jump = 0; for (let i = 2; i < side.length; i++) jump = Math.max(jump, Math.abs(side[i] - 2 * side[i - 1] + side[i - 2]));
    assert.ok(jump < 0.01, String(jump)); assert.ok(side.every(Number.isFinite)); assert.ok(side.subarray(Math.round(2.55 * RATE)).every((value) => value === 0));
  }
});
