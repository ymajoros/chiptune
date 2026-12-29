import { test } from "node:test";
import assert from "node:assert/strict";
import { SUSTAIN_ANCHORS, playSustained } from "./sustainedPartials.ts";
import { SUSTAIN_TABLES } from "./sustainTables.ts";

const note = [{ start: 0.05, dur: 0.8, pitch: 67, velocity: 100 }];
const energy = (samples: Float32Array): number => samples.reduce((sum, value) => sum + value * value, 0);

test("every table is complete", () => {
  for (const [name, table] of Object.entries(SUSTAIN_TABLES)) for (const row of table.rows) {
    assert.equal(row.level.length, SUSTAIN_ANCHORS.length, name); assert.equal(row.rise.length, 3, name); assert.equal(row.noise.length, 4, name);
    assert.ok([...row.level, ...row.rise, ...row.noise].every(Number.isFinite), name);
  }
});

test("a section is wide, a soloist stands in one place", () => {
  const correlation = ([left, right]: [Float32Array, Float32Array]): number => left.reduce((sum, value, index) => sum + value * right[index], 0) / Math.sqrt(energy(left) * energy(right));
  assert.ok(correlation(playSustained(note, 1.4, { table: "strings", players: 8 })) < 0.8);
  assert.ok(correlation(playSustained(note, 1.4, { table: "trumpet" })) > 0.99);
});

test("more players do not make a much louder section, and notes end", () => {
  const few = playSustained(note, 1.8, { table: "strings", players: 4 }), many = playSustained(note, 1.8, { table: "strings", players: 12 });
  const ratio = energy(many[0]) / energy(few[0]); assert.ok(ratio > 0.4 && ratio < 2.5, String(ratio));
  assert.ok(many[0].every(Number.isFinite)); assert.ok(many[0].subarray(-8000).every((value) => Math.abs(value) < 1e-3));
});
