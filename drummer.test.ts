import { test } from "node:test";
import assert from "node:assert/strict";
import { playDrums } from "./drummer.ts";
import { samplesIn } from "./drumModes.ts";
import * as rock from "./rockKitTables.ts";

const likeness = (left: Float32Array, right: Float32Array): number => {
  let product = 0, energyLeft = 0, energyRight = 0;
  left.forEach((value, index) => { product += value * right[index]; energyLeft += value ** 2; energyRight += right[index] ** 2; });
  return product / Math.sqrt(energyLeft * energyRight);
};

/** What is left once the low end is taken away. */
const top = (samples: Float32Array): Float32Array => {
  const slope = samples.map((value, index) => value - (samples[index - 1] ?? 0));
  return slope.map((value, index) => value - (slope[index - 1] ?? 0));
};
const fourStrikes = (pitch: number): Float32Array[] => {
  const track = playDrums([0, 1, 2, 3].map((start) => ({ start, pitch, velocity: 100 })), 4);
  return [0, 1, 2, 3].map((start) => track.slice(samplesIn(start), samplesIn(start) + 6000));
};

// Recorded kits: repeated strikes are 0.95 alike or more for skins, but their top end never is.
test("the attack and the wires are new at every strike", () => {
  for (const pitch of [36, 38, 39, 42]) {
    const strikes = fourStrikes(pitch).map(top);
    for (let index = 1; index < 4; index++) {
      const value = likeness(strikes[0], strikes[index]);
      assert.ok(value < 0.6, `drum ${pitch}: likeness ${value}`);
    }
  }
});

test("the body of a drum stays the same drum", () => {
  for (const pitch of [36, 38]) {
    const strikes = fourStrikes(pitch);
    for (let index = 1; index < 4; index++) {
      const value = likeness(strikes[0], strikes[index]);
      assert.ok(value > 0.75, `drum ${pitch}: likeness ${value}`);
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

test("snapping fingers ring once near 2 kHz and are gone in milliseconds", () => {
  const sound = playDrums([{ start: 0, pitch: 39, velocity: 110 }], 0.2, { fingers: 1 });
  const peak = sound.reduce((best, value, index) => (Math.abs(value) > Math.abs(sound[best]) ? index : best), 0);
  const energy = (from: number, to: number): number => sound.subarray(peak + from * 44.1, peak + to * 44.1).reduce((sum, value) => sum + value * value, 0) / (to - from);
  assert.ok(10 * Math.log10(energy(8, 12) / energy(0, 1)) < -20);
  const at = (frequency: number): number => {
    let cosine = 0, sine = 0;
    for (let index = 0; index < 600; index++) { const angle = (2 * Math.PI * frequency * index) / 44100; cosine += sound[index + 380] * Math.cos(angle); sine += sound[index + 380] * Math.sin(angle); }
    return Math.hypot(cosine, sine);
  };
  assert.ok(at(2100) > 3 * at(900) && at(2100) > 2 * at(6000));
});

test("a drum of one's own replaces that of the kit, and only that one", () => {
  const hit = (pitch: number) => [{ start: 0.05, pitch, velocity: 100 }], mine = { own: { 36: Object.values(rock)[0] } };
  assert.ok(Math.abs(likeness(playDrums(hit(36), 1, mine), playDrums(hit(36), 1, {}))) < 0.9);
  assert.deepEqual(playDrums(hit(38), 1, mine), playDrums(hit(38), 1, {}));
});
