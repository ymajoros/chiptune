import { test } from "node:test";
import assert from "node:assert/strict";
import { playBrass, playSection } from "./brass.ts";

/** Share of the energy that changes fast: a rough brightness. */
const brightness = (samples: Float32Array): number => {
  let fast = 0, all = 0;
  for (let index = 1; index < samples.length; index++) { fast += (samples[index] - samples[index - 1]) ** 2; all += samples[index] ** 2; }
  return fast / all;
};
const note = (velocity: number) => [{ start: 0.05, dur: 0.5, pitch: 70, velocity }];

test("blown harder, brass is brighter and not only louder", () => {
  for (const kind of ["trumpet", "trombone", "saxophone"] as const) {
    assert.ok(brightness(playBrass(note(120), 1, kind)) > 1.4 * brightness(playBrass(note(50), 1, kind)), kind);
  }
});

test("notes stay finite, below full scale, and end", () => {
  const sound = playSection(note(127), 1.5, [{ kind: "trumpet" }, { kind: "saxophone", octave: -1 }]);
  assert.ok(sound.every((value) => Math.abs(value) < 3));
  assert.ok(sound.subarray(-8000).every((value) => Math.abs(value) < 1e-3));
});
