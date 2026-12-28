import { test } from "node:test";
import assert from "node:assert/strict";
import { playOrgan, rotarySpeaker, scannerChorus } from "./organ.ts";

const level = (samples: Float32Array, from: number, to: number): number => {
  const part = samples.subarray(Math.round(from * 44100), Math.round(to * 44100));
  return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length + 1e-12);
};

test("a key is a switch: full level at once, steady, then silence", () => {
  for (const model of ["tonewheel", "transistor"] as const) {
    const sound = playOrgan([{ start: 0.1, dur: 1, pitch: 60 }], 1.5, { model });
    const steady = level(sound, 0.5, 0.9);
    assert.ok(level(sound, 0, 0.095) < -80, model);
    assert.ok(Math.abs(level(sound, 0.106, 0.126) - steady) < 2, `${model} start`);
    assert.ok(Math.abs(level(sound, 0.95, 1.05) - steady) < 1, `${model} end`);
    assert.ok(level(sound, 1.12, 1.4) < -80, `${model} release`);
  }
});

test("percussion sounds on a detached note only", () => {
  const extra = (notes: { start: number; dur: number; pitch: number }[], at: number): number =>
    level(playOrgan(notes, 2, { percussion: 2 }), at, at + 0.05) - level(playOrgan(notes, 2), at, at + 0.05);
  assert.ok(extra([{ start: 0.5, dur: 0.5, pitch: 60 }], 0.51) > 1);
  assert.ok(Math.abs(extra([{ start: 0, dur: 1.5, pitch: 48 }, { start: 0.8, dur: 0.5, pitch: 60 }], 0.81)) < 0.2);
});

test("chorus and rotary speaker stay finite and keep the level", () => {
  const dry = playOrgan([{ start: 0, dur: 1, pitch: 57 }], 1);
  const wet = rotarySpeaker(scannerChorus(dry), { speed: 1, drive: 0 });
  for (const channel of wet) {
    assert.ok(channel.every(Number.isFinite));
    assert.ok(Math.abs(level(channel, 0.2, 0.9) - level(dry, 0.2, 0.9)) < 6);
  }
});
