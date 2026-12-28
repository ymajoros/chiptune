import { test } from "node:test";
import assert from "node:assert/strict";
import { strikeTable, type DrumTable } from "./acousticDrums.ts";
import * as tables from "./drumTables.ts";
import { makeFilter, samplesIn, withSeed } from "./drumModes.ts";

const strike = (table: DrumTable, force = 0.85) => withSeed(5, () => strikeTable(table, force));
/** Energy above 1.5 kHz between two moments, dB. */
const highEnergy = (samples: Float32Array, from: number, to: number): number => {
  const filter = makeFilter(1500, 0.7, "high");
  const start = samplesIn(from), end = samplesIn(to);
  let energy = 0;
  samples.forEach((value, index) => { const high = filter(value); if (index >= start && index < end) energy += high * high; });
  return 10 * Math.log10(energy / (end - start));
};
const energy = (samples: Float32Array): number => 10 * Math.log10(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

test("every table gives a finite sound that dies away", () => {
  for (const [name, table] of Object.entries(tables)) {
    const samples = strike(table);
    assert.ok(samples.every(Number.isFinite), name);
    assert.ok(energy(samples.subarray(0, samplesIn(0.1))) - energy(samples.subarray(-samplesIn(0.05))) > 25, name);
  }
});

test("a bass drum is a thud, not a clang", () => {
  const samples = strike(tables.kickDamped);
  assert.ok(energy(samples.subarray(0, samplesIn(0.3))) - highEnergy(samples, 0, 0.3) > 22);
});

test("the snare wires answer after the stick", () => {
  const samples = strike(tables.snareDeep);
  assert.ok(highEnergy(samples, 0.03, 0.06) > highEnergy(samples, 0.006, 0.011) + 2);
});
