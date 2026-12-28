import { test } from "node:test";
import assert from "node:assert/strict";
import { playDrums } from "./drummer.ts";
import { samplesIn } from "./drumModes.ts";

const likeness = (left: Float32Array, right: Float32Array): number => {
  let product = 0, energyLeft = 0, energyRight = 0;
  left.forEach((value, index) => { product += value * right[index]; energyLeft += value ** 2; energyRight += right[index] ** 2; });
  return product / Math.sqrt(energyLeft * energyRight);
};

test("no two equal strikes are copies of each other", () => {
  for (const pitch of [36, 38, 39, 42]) {
    const track = playDrums([0, 1, 2, 3].map((start) => ({ start, pitch, velocity: 100 })), 4);
    const strikes = [0, 1, 2, 3].map((start) => track.subarray(samplesIn(start), samplesIn(start) + 3000));
    for (let index = 1; index < 4; index++) {
      const value = likeness(strikes[0], strikes[index]);
      assert.ok(value < 0.998, `drum ${pitch}: likeness ${value}`);
    }
  }
});

test("a harder stroke is louder, and the same seed plays the same thing", () => {
  // eight strikes, so that the difference between two strikes averages out
  const energy = (velocity: number) =>
    playDrums(Array.from({ length: 8 }, (_, index) => ({ start: index * 0.5, pitch: 38, velocity })), 4.5).reduce((sum, value) => sum + value * value, 0);
  const decibelsApart = 10 * Math.log10(energy(120) / energy(70));
  assert.ok(decibelsApart > 3.5 && decibelsApart < 8, `${decibelsApart} dB`);
  const hits = [{ start: 0, pitch: 36, velocity: 90 }, { start: 0.2, pitch: 42, velocity: 60 }];
  assert.deepEqual(playDrums(hits, 1), playDrums(hits, 1));
});
