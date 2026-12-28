// node --test drums.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_RATE, makeFilter, perceivedLevel } from "./drumModes.ts";
import { drumSilences, prepareDrums, renderDrum, strikeDrum } from "./drums.ts";

const HI_HATS = { closed: 42, open: 46 };
const SNARE = 38;

/** Level in dB between two times (seconds), of the band `low`..`high` Hz. */
function level(samples: Float32Array, from: number, to: number, low = 20, high = 19000): number {
  const highPass = makeFilter(low, 0.7, "high");
  const lowPass = makeFilter(high, 0.7, "low");
  let energy = 1e-12;
  samples.forEach((sample, index) => {
    const filtered = lowPass(highPass(sample));
    if (index >= from * SAMPLE_RATE && index < to * SAMPLE_RATE) energy += filtered ** 2;
  });
  return 10 * Math.log10(energy / ((to - from) * SAMPLE_RATE));
}

const peak = (samples: Float32Array): number => samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);

test("every GM drum sounds, stays under full scale and ends on silence", () => {
  for (let note = 35; note <= 82; note++) {
    const strike = strikeDrum(note, 127, note);
    assert.ok(strike.every(Number.isFinite), `drum ${note}`);
    assert.ok(peak(strike) > 0.01 && peak(strike) < 1, `drum ${note}: peak ${peak(strike).toFixed(2)}`);
    assert.ok(Math.abs(strike[strike.length - 1]) < 1e-3, `drum ${note} is cut off`);
  }
});

test("a seed replays the same strike, and two ordinary ones differ", () => {
  assert.deepEqual(strikeDrum(SNARE, 100, 7), strikeDrum(SNARE, 100, 7));
  assert.notDeepEqual(strikeDrum(SNARE, 100, 7), strikeDrum(SNARE, 100, 8));
  assert.notDeepEqual(renderDrum(HI_HATS.closed, 100), renderDrum(HI_HATS.closed, 100));
});

test("the snare is never bare noise: its wires fall silent with the head", () => {
  for (const velocity of [60, 108]) {
    const strike = strikeDrum(SNARE, velocity, 1);
    for (const time of [0.005, 0.04, 0.08, 0.12]) {
      const wires = level(strike, time, time + 0.04, 2500, 14000);
      const head = level(strike, time, time + 0.04, 150, 700);
      assert.ok(wires < head + 1, `velocity ${velocity} at ${time} s: wires ${wires.toFixed(1)}, head ${head.toFixed(1)}`);
    }
  }
});

test("a harder blow is brighter, not just louder", () => {
  for (const note of [36, SNARE, HI_HATS.closed, 49, 51]) {
    const brightness = (velocity: number) => {
      const strike = strikeDrum(note, velocity, 3);
      return level(strike, 0, 0.1, 2500, 14000) - level(strike, 0, 0.1, 40, 1500);
    };
    assert.ok(brightness(124) > brightness(44) + 1.5, `drum ${note}`);
  }
});

test("a hit is as loud as its own velocity asks, whichever kept strike it reuses", () => {
  for (const velocity of [30, 64, 82, 83, 127]) {
    const wanted = -20.5 + 24 * Math.log10(velocity / 127);
    assert.ok(Math.abs(perceivedLevel(renderDrum(SNARE, velocity)) - wanted) < 0.2, `velocity ${velocity}`);
  }
});

test("prepared drums are ready: nothing is computed during playback", () => {
  const hits = [36, SNARE, HI_HATS.closed, HI_HATS.closed, 49].map((pitch) => ({ pitch, velocity: 90 }));
  prepareDrums(hits);
  const original = Math.random;
  Math.random = () => assert.fail("a strike was computed");
  try {
    for (let pass = 0; pass < 3; pass++) for (const hit of hits) renderDrum(hit.pitch, hit.velocity);
  } finally {
    Math.random = original;
  }
});

test("any hi-hat silences the open one, without a click", () => {
  const open = { start: 1, pitch: HI_HATS.open };
  const together = { start: 1, pitch: HI_HATS.closed };
  const closed = { start: 1.25, pitch: HI_HATS.closed };
  const later = { start: 2, pitch: HI_HATS.open };
  assert.deepEqual([...drumSilences([later, closed, together, open])], [[open, 0.25]]);

  const cut = renderDrum(HI_HATS.open, 110, 0.25);
  assert.ok(level(cut, 0.28, 0.3) < level(cut, 0.2, 0.25) - 20);
  const steepest = (from: number, to: number) => {
    let step = 0;
    for (let index = from; index < to; index++) step = Math.max(step, Math.abs(cut[index] - cut[index - 1]));
    return step;
  };
  const at = 0.25 * SAMPLE_RATE;
  assert.ok(steepest(at, cut.length) <= steepest(1, at));
});
