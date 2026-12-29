import assert from "node:assert/strict";
import { test } from "node:test";
import { playDrums } from "./drummer.ts";
import { SAMPLE_RATE, withSeed } from "./drumModes.ts";
import * as rock from "./rockKitTables.ts";
import { strikeMeasured } from "./struckPartials.ts";

const peakOf = (sound: Float32Array, from = 0, to = sound.length): number => { let peak = 0; for (let k = from; k < to; k++) peak = Math.max(peak, Math.abs(sound[k])); return peak; };
const energyOf = (sound: Float32Array, from: number, to: number): number => { let sum = 0; for (let k = from; k < Math.min(to, sound.length); k++) sum += sound[k] ** 2; return sum; };
const names = Object.keys(rock) as (keyof typeof rock)[];

test("every drum of the rock kit speaks at once, dies away and never blows up", () => {
  for (const name of names) for (const [seed, force] of [[3, 0.2], [4, 0.6], [5, 1], [6, 1], [7, 0.9]]) {
    const sound = withSeed(seed, () => strikeMeasured(rock[name], force));
    assert.ok(sound.every(Number.isFinite), name);
    const peak = peakOf(sound);
    assert.ok(peak > 0.01 && peak < 4, `${name} at ${force}: peak ${peak}`);
    assert.ok(peakOf(sound, 0, Math.round(0.03 * SAMPLE_RATE)) > 0.5 * peak, `${name}: late attack`);
    assert.ok(Math.abs(sound[sound.length - 1]) < 1e-3 * peak, `${name}: cut at the end`);
  }
});
test("two strikes are never the same, one seed always gives the same", () => {
  const strike = (seed: number) => withSeed(seed, () => strikeMeasured(rock.snareDeep, 0.8));
  assert.deepEqual(strike(5), strike(5));
  assert.notDeepEqual(strike(5), strike(6));
});
test("the kick is a low push with a click, not a tin can", () => {
  const sound = withSeed(2, () => strikeMeasured(rock.kick, 0.9));
  let low = 0, smooth = 0; const coefficient = 1 - Math.exp((-2 * Math.PI * 160) / SAMPLE_RATE);
  for (const value of sound) { smooth += coefficient * (value - smooth); low += smooth * smooth; }
  assert.ok(low / energyOf(sound, 0, sound.length) > 0.6);
  assert.ok(energyOf(sound, Math.round(0.3 * SAMPLE_RATE), sound.length) < 0.02 * energyOf(sound, 0, sound.length));
});
test("the drummer plays the rock kit when asked, at the levels of the other kit", () => {
  const hits = [36, 38, 42, 46, 49, 51, 41, 48].map((pitch, index) => ({ start: index * 0.5, pitch, velocity: 100 }));
  const soft = playDrums(hits, 5, { seed: 1 }), loud = playDrums(hits, 5, { seed: 1, kit: "rock" });
  assert.notDeepEqual(soft, loud);
  hits.forEach((hit) => { const from = Math.round(hit.start * SAMPLE_RATE), to = from + Math.round(0.45 * SAMPLE_RATE); const gap = 10 * Math.log10(energyOf(loud, from, to) / energyOf(soft, from, to)); assert.ok(Math.abs(gap) < 9, `${hit.pitch}: ${gap} dB`); });
});

test("a strike with a rise starts from silence and is unchanged afterwards", () => {
  const plain = withSeed(3, () => strikeMeasured({ ...rock[names[0]], rise: 0 }, 0.9)), risen = withSeed(3, () => strikeMeasured({ ...rock[names[0]], rise: 0.002 }, 0.9));
  assert.equal(risen[0], 0);
  for (let k = Math.ceil(0.002 * SAMPLE_RATE); k < risen.length; k += 50) assert.equal(risen[k], plain[k]);
});
