import { test } from "node:test";
import assert from "node:assert/strict";
import { largeCrash } from "./crash.ts";
import { samplesIn } from "./drumModes.ts";

const loudness = (samples: Float32Array, from: number, seconds = 0.1): number => {
  const part = samples.subarray(samplesIn(from), samplesIn(from + seconds));
  return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length);
};

test("the wash fades slowly and is never cut", () => {
  const crash = largeCrash(0.88);
  assert.ok(crash.every(Number.isFinite));
  const [early, second, late, end] = [0.1, 1.1, 3, 5.8].map((time) => loudness(crash, time));
  assert.ok(early - second > 4 && early - second < 16, `one second: ${early - second} dB`);
  assert.ok(early - late > 18 && early - late < 40, `three seconds: ${early - late} dB`);
  assert.ok(early - end > 60, `end: ${early - end} dB`);
});

test("the same seed gives the same strike, another seed another one", () => {
  assert.deepEqual(largeCrash(0.8, { seed: 3 }), largeCrash(0.8, { seed: 3 }));
  assert.notDeepEqual(largeCrash(0.8, { seed: 3 }), largeCrash(0.8, { seed: 4 }));
});
