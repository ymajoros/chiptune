import { test } from "node:test";
import assert from "node:assert/strict";
import { renderDrum } from "./drums.ts";

const SR = 44100;

/** Energy of x[from..to] seconds at frequency f, by direct projection. */
function energyAt(x: Float32Array, f: number, from: number, to: number): number {
  let re = 0, im = 0;
  for (let k = Math.floor(from * SR); k < Math.min(x.length, to * SR); k++) {
    re += x[k] * Math.cos((2 * Math.PI * f * k) / SR);
    im += x[k] * Math.sin((2 * Math.PI * f * k) / SR);
  }
  return re * re + im * im;
}
const band = (x: Float32Array, lo: number, hi: number, from: number, to: number) => {
  let e = 0;
  for (let f = lo; f < hi; f += 25) e += energyAt(x, f, from, to);
  return e;
};

test("every GM drum is finite, stays under full scale and ends on silence", () => {
  for (let note = 35; note <= 81; note++) {
    const x = renderDrum(note, 127);
    assert.ok(x.every((v) => Number.isFinite(v) && Math.abs(v) < 1), `drum ${note}`);
    assert.ok(Math.abs(x[x.length - 1]) < 0.01, `drum ${note} is cut off`);
  }
});

test("the snare's wires do not outlive its head", () => {
  let head = 0, wires = 0;
  for (let i = 0; i < 3; i++) {
    const x = renderDrum(38, 127);
    head += band(x, 150, 1300, 0.05, 0.12);
    wires += band(x, 1300, 12000, 0.05, 0.12);
  }
  assert.ok(head > 0.7 * wires, `head/wires after 50 ms: ${(head / wires).toFixed(2)}`);
});

test("repeated hits differ, and velocity only scales them", () => {
  const a = renderDrum(42, 127), b = renderDrum(42, 127);
  assert.notDeepEqual(a, b);
  const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak(renderDrum(42, 40)) < peak(a) / 2);
});
