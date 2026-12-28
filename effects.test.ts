// node --test effects.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createEffect, createEffectChain, EFFECT_PRESETS, type EffectSettings } from "./effects.ts";
import { DEFAULT_OPTS, renderStereo } from "./synth.ts";
import type { Note, Song } from "./midiParse.ts";

const SAMPLE_RATE = 44100;
const all: EffectSettings[][] = [EFFECT_PRESETS.shimmeringGuitar(140), EFFECT_PRESETS.flangedGuitar(), EFFECT_PRESETS.flangedBass(), EFFECT_PRESETS.drivenOrgan(), EFFECT_PRESETS.distantStrings()];
const tone = (length: number, frequency: number): Float32Array => Float32Array.from({ length }, (_, index) => 0.5 * Math.sin((2 * Math.PI * frequency * index) / SAMPLE_RATE));
const level = (samples: Float32Array): number => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

test("cutting the sound into blocks changes nothing", () => {
  for (const settings of all) {
    const whole = [tone(20000, 220), tone(20000, 331)], pieces = [tone(20000, 220), tone(20000, 331)];
    createEffectChain(settings, SAMPLE_RATE).process(whole[0], whole[1]);
    const chain = createEffectChain(settings, SAMPLE_RATE);
    for (let start = 0; start < 20000; start += 777) chain.process(pieces[0].subarray(start, start + 777), pieces[1].subarray(start, start + 777));
    assert.deepEqual(pieces, whole);
  }
});
test("silence stays silent", () => {
  for (const settings of all) { const left = new Float32Array(5000), right = new Float32Array(5000); createEffectChain(settings, SAMPLE_RATE).process(left, right); assert.equal(level(left) + level(right), 0); }
});
test("extreme settings stay bounded", () => {
  const extreme: EffectSettings[] = [
    { kind: "chorus", delay: 1, depth: 1, rate: 99, mix: 9 }, { kind: "flanger", shortest: 0, longest: 1, period: 0, resonance: 5, mix: 9, keepBelow: 0 },
    { kind: "drive", drive: 1e9, speaker: 1e9, level: 1 }, { kind: "echo", time: 0, feedback: 5, mix: 9 }, { kind: "room", seconds: Number.NaN, before: -1, mix: 9 }, { kind: "room", seconds: 1e9, before: 9, mix: 1 },
  ];
  for (const settings of extreme) { const left = tone(3 * SAMPLE_RATE, 110), right = tone(3 * SAMPLE_RATE, 110); createEffect(settings, SAMPLE_RATE).process(left, right); assert.ok(left.every((value) => Math.abs(value) < 40), settings.kind); }
});
test("the echo falls at its time, on the other side", () => {
  const left = new Float32Array(30000), right = new Float32Array(30000); left[0] = 1;
  createEffect({ kind: "echo", time: 0.25, feedback: 0, mix: 1 }, SAMPLE_RATE).process(left, right);
  assert.equal(right.findIndex((value) => value !== 0), 11025); assert.ok(left.subarray(1).every((value) => value === 0));
});
test("the room falls by 60 dB in about the time asked", () => {
  const left = new Float32Array(3 * SAMPLE_RATE), right = new Float32Array(3 * SAMPLE_RATE); left[0] = right[0] = 1;
  createEffect({ kind: "room", seconds: 2, before: 0, mix: 1 }, SAMPLE_RATE).process(left, right);
  const at = (seconds: number): number => 20 * Math.log10(level(left.subarray(seconds * SAMPLE_RATE, (seconds + 0.2) * SAMPLE_RATE)));
  const drop = at(0.3) - at(1.3); assert.ok(drop > 27 && drop < 60, `${drop.toFixed(1)} dB in one second`); // 30 dB, more in the treble
});
test("the flanger leaves the low end alone", () => {
  const input = tone(SAMPLE_RATE, 45), left = tone(SAMPLE_RATE, 45), right = tone(SAMPLE_RATE, 45);
  createEffectChain(EFFECT_PRESETS.flangedBass(), SAMPLE_RATE).process(left, right);
  assert.ok(Math.abs(20 * Math.log10(level(left) / level(input))) < 1.5);
});
test("drums stay dry and the other parts do not", () => {
  const note = (track: number, channel: number, pitch: number): Note => ({ start: 0, dur: 0.4, pitch, velocity: 100, channel, track });
  const song = (notes: Note[]): Song => ({ ppq: 480, tempoBpm: 120, duration: 1, notes, lyrics: [], meta: [], programs: [] });
  const options = { ...DEFAULT_OPTS, drums: true }, room = EFFECT_PRESETS.distantStrings();
  const [drumLeft, drumRight] = renderStereo(song([note(0, 9, 38)]), { ...options, partEffects: { "0:9": room } }); // noise differs at each render, but a dry drum is the same on both sides
  assert.ok(level(drumLeft) > 0 && drumLeft.every((value, index) => value === drumRight[index]));
  const [left, right] = renderStereo(song([note(1, 0, 60)]), { ...options, partEffects: { "1:0": room } });
  assert.ok(level(left.subarray(30000)) > 0 && left.some((value, index) => value !== right[index]));
  const [dry] = renderStereo(song([note(1, 0, 60)]), options); assert.equal(level(dry.subarray(30000)), 0);
});
