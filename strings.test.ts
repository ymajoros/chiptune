// node --test strings.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { PLUCKS, GM_PLUCKS, answering, pluckString, stringLoop, type StringQuality } from "./strings.ts";
import { gmVoice } from "./gm.ts";

const SR = 44100, hz = (p: number) => 440 * 2 ** ((p - 69) / 12);
const note = (name: string, p: number, quality: StringQuality, seconds = 1, release = 0) => { const o = new Float32Array(SR * seconds); pluckString(o, hz(p), SR, PLUCKS[name], { quality, name, hard: 1, release }); return o; };
const phase = (x: Float32Array, k: number, f: number) => { let a = 0, b = 0; for (let i = 0; i < 8192; i++) { const h = x[k + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 8192)), w = (2 * Math.PI * f * (k + i)) / SR; a += h * Math.cos(w); b -= h * Math.sin(w); } return Math.atan2(b, a); };
const rms = (x: Float32Array, a: number, b: number) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));

test("every instrument is in tune at both qualities", () => {
  for (const name of Object.keys(PLUCKS)) for (const q of [1, 2] as const) for (const p of [45, 57, 69, 81]) {
    const x = note(name, p, q), f = hz(p); let d = phase(x, 5900, f) - phase(x, 5000, f); d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    const cents = 1200 * Math.log2(1 + (d * SR) / (2 * Math.PI * 900) / f); assert.ok(Math.abs(cents) < 4, `${name} ${p} quality ${q}: ${cents.toFixed(1)} cents`);
  }
});
test("notes stay finite, start without a step and die away", () => {
  for (const name of Object.keys(PLUCKS)) for (const p of [28, 40, 60, 88, 100]) {
    const x = note(name, p, 2, 2, 8000); assert.ok(x.every(Number.isFinite)); const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.05 && peak < 3, `${name} ${p}: peak ${peak}`); assert.ok(Math.abs(x[0]) < 0.2 * peak); assert.ok(rms(x, SR, SR + 4000) < rms(x, 1000, 5000));
  }
});
test("the hand stops the string", () => { const n = 2 * SR, free = note("steel", 52, 1, 2), held = note("steel", 52, 1, 2, SR); assert.ok(rms(held, n - 8000, n) < 0.1 * rms(free, n - 8000, n)); });
test("the loop never gains energy", () => { for (const c of Object.values(PLUCKS)) for (let p = 24; p < 104; p++) { const l = stringLoop(hz(p), SR, c); assert.ok(l.g < 1 && l.a >= 0 && l.a < 1 && Math.abs(l.s) < 1 && Math.abs(l.c) < 1 && l.n >= 2, `${p} ${JSON.stringify(l)}`); } });
test("an open string answers its octave, not a stranger, nor itself", () => { assert.equal(answering(hz(52), [40]).length, 1); assert.equal(answering(hz(53), [40]).length, 0); assert.equal(answering(hz(40), [40]).length, 0); });
test("the General MIDI voices name their pluck", () => { for (const [n, name] of Object.entries(GM_PLUCKS)) assert.equal(gmVoice(+n).ks?.pluck, name); });
