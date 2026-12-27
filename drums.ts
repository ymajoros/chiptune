/**
 * drums.ts — synthesize a General MIDI drum hit (channel 10 / index 9).
 *
 * Percussion isn't pitched playback, it's a transient shaped by physics, so each
 * type has its own recipe rather than an engine + note:
 *   kick  = a sine whose pitch drops fast (the "thump"), quick amp decay
 *   snare = a head ringing on its membrane modes + wires that the head rattles
 *   toms  = pitched sine thump, tuned by the drum
 *   hats, cymbals = a metal plate: a hundred or so uneven modes, each dying at
 *           its own speed, with only a breath of noise from the stick
 * The GM drum map keys these off the note number (36 kick, 38 snare, 42 hat…).
 */

const SR = 44100;

const rnd = () => Math.random() * 2 - 1;

/** One-pole high-pass (for hats/cymbals): y = x - lp, lp += a*(x-lp). */
function makeHP(a: number) {
  let lp = 0;
  return (x: number) => {
    lp += a * (x - lp);
    return x - lp;
  };
}

/** Sine with an exponential pitch drop from f0 to f1, and exponential amp decay. */
function thump(n: number, f0: number, f1: number, pitchTau: number, ampTau: number, click = 0): Float32Array {
  const out = new Float32Array(n);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const f = f1 + (f0 - f1) * Math.exp(-t / pitchTau);
    ph += (2 * Math.PI * f) / SR;
    let s = Math.sin(ph) * Math.exp(-t / ampTau);
    if (click && k < 60) s += click * rnd() * (1 - k / 60); // attack transient
    out[k] = s;
  }
  return out;
}

/** Decaying filtered noise (snare wires, air). */
function noiseBurst(n: number, ampTau: number, hpA: number): Float32Array {
  const out = new Float32Array(n);
  const hp = makeHP(hpA);
  for (let k = 0; k < n; k++) out[k] = hp(rnd()) * Math.exp(-(k / SR) / ampTau);
  return out;
}

/** Stateful RBJ band-pass (for the snare's "crack" / tuned noise). */
function makeBP(fc: number, q: number) {
  const w0 = (2 * Math.PI * fc) / SR;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0,
    b2 = -alpha / a0,
    a1 = (-2 * Math.cos(w0)) / a0,
    a2 = (1 - alpha) / a0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  return (x: number) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** One vibration mode: frequency (Hz), amplitude, decay time constant (s). */
type Mode = [freq: number, amp: number, tau: number];

/** Add four decaying sines to `out`: y = c*y1 - q*y2 for each. */
function ringFour(out: Float32Array, m: number, c: Float64Array, q: Float64Array, y1: Float64Array, y2: Float64Array): void {
  const c0 = c[0], c1 = c[1], c2 = c[2], c3 = c[3], q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3];
  let a1 = y1[0], b1 = y1[1], d1 = y1[2], e1 = y1[3], a2 = y2[0], b2 = y2[1], d2 = y2[2], e2 = y2[3];
  for (let k = 0; k < m; k++) {
    const a = c0 * a1 - q0 * a2, b = c1 * b1 - q1 * b2, d = c2 * d1 - q2 * d2, e = c3 * e1 - q3 * e2;
    out[k] += a + b + d + e;
    a2 = a1; a1 = a; b2 = b1; b1 = b; d2 = d1; d1 = d; e2 = e1; e1 = e;
  }
}

/**
 * Sum of decaying sines, each with its own decay — what makes a hit read as a
 * skin or as metal rather than as a puff of air. Every mode is a two-multiply
 * recurrence, stopped once it is 52 dB down; they run four at a time because a
 * lone recurrence spends most of its time waiting for its own previous sample.
 */
function ringModes(n: number, modes: Mode[]): Float32Array {
  const out = new Float32Array(n);
  // longest first, so the four modes of a group stop at about the same time
  const live = modes.filter(([f]) => f < SR * 0.46).sort((a, b) => b[2] - a[2]);
  const c = new Float64Array(4), q = new Float64Array(4), y1 = new Float64Array(4), y2 = new Float64Array(4);
  for (let i = 0; i < live.length; i += 4) {
    c.fill(0); q.fill(0); y1.fill(0); y2.fill(0);
    for (let j = 0; j < 4 && i + j < live.length; j++) {
      const [f, a, tau] = live[i + j];
      const w = (2 * Math.PI * f) / SR, r = Math.exp(-1 / (tau * SR)), ph = 2 * Math.PI * Math.random();
      c[j] = 2 * r * Math.cos(w);
      q[j] = r * r;
      y1[j] = (a * Math.sin(ph - w)) / r;
      y2[j] = (a * Math.sin(ph - 2 * w)) / (r * r);
    }
    ringFour(out, Math.min(n, Math.ceil(live[i][2] * 6 * SR)), c, q, y1, y2);
  }
  return out;
}

/**
 * A struck metal plate: `count` modes spread unevenly from `lo` to `hi` Hz. The
 * higher a mode, the sooner it dies. `tilt` > 0 favours the high modes. Drawn
 * afresh on each call, so no two strikes are the same.
 */
function plate(n: number, count: number, lo: number, hi: number, tau: number, tilt: number): Float32Array {
  const modes: Mode[] = [];
  for (let i = 0; i < count; i++) {
    const f = lo * (hi / lo) ** ((i + 0.15 + 0.7 * Math.random()) / count);
    const amp = ((0.4 + 0.6 * Math.random()) * (f / lo) ** tilt) / Math.sqrt(count);
    modes.push([f, amp, tau * (0.6 + 0.8 * Math.random()) * (lo / f) ** 0.45]);
  }
  return ringModes(n, modes);
}

/** Hi-hat: two small cymbals pressed together; `tau` is how loosely. */
function hiHat(n: number, tau: number): Float32Array {
  const out = plate(n, 150, 3600, 15500, tau * 1.3, 0.35);
  const hp = makeHP(0.5);
  const stick = makeBP(8500, 0.7);
  const stickTau = Math.min(0.012, tau * 0.3);
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const air = stick(rnd()) * (0.5 * Math.exp(-t / stickTau) + 0.16 * Math.exp(-t / tau));
    out[k] = hp(out[k]) * Math.min(1, t / 0.0005) * Math.exp(-t / (tau * 3)) + air;
  }
  return out;
}

/** Crash, splash, china: a large plate; the sparkle fades before the low modes. */
function crashCymbal(n: number, lo: number, tau: number, air: number): Float32Array {
  const out = plate(n, 200, lo, 14500, tau, 0.22);
  const hp = makeHP(0.12);
  const stick = makeBP(6500, 0.6);
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    out[k] = hp(out[k]) * Math.min(1, 0.35 + t / 0.006)
      + stick(rnd()) * (0.8 * Math.exp(-t / 0.03) + air * Math.exp(-t / 0.25));
  }
  return out;
}

/** Ride: the stick's "ting" (`ting` modes, inharmonic so it is not a note) over a plate that whispers. */
function rideCymbal(n: number, ting: Mode[], wash: number): Float32Array {
  const out = plate(n, 170, 900, 14000, 0.42, 0.3);
  const ping = ringModes(n, ting.map(([f, a, tau]): Mode => [f * (1 + 0.01 * rnd()), a, tau]));
  const hp = makeHP(0.08);
  const stick = makeBP(5200, 1);
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    out[k] = wash * hp(out[k]) * Math.min(1, 0.2 + t / 0.01) + ping[k] 
      + stick(rnd()) * (0.5 * Math.exp(-t / 0.003) + 0.03 * Math.exp(-t / 0.2));
  }
  return out;
}

// Modes of a round membrane, relative to the lowest: ratio, amplitude, decay (s).
const HEAD: Mode[] = [
  [1, 1, 0.05], [1.59, 0.8, 0.045], [2.14, 0.6, 0.04], [2.3, 0.5, 0.037],
  [2.65, 0.45, 0.034], [2.92, 0.4, 0.03], [3.5, 0.34, 0.026], [4.6, 0.28, 0.022],
  [5.9, 0.22, 0.018], [7.4, 0.17, 0.015], [9.3, 0.13, 0.012], [11.8, 0.1, 0.01],
];

/**
 * Snare: a head on its real modes, and wires that only sound because the head
 * shakes them. Left to ring by themselves the wires are plain filtered noise
 * ("shhh"), so their level follows the head: they rattle twice per cycle of it
 * and stop with it.
 */
function snare(n: number): Float32Array {
  const f0 = 190 * (1 + 0.012 * rnd());
  const head = ringModes(n, HEAD.map(([r, a, tau]): Mode => [r * f0, a, tau]));
  const low = makeBP(1900, 1.5), mid = makeBP(3500, 1.3), high = makeBP(6500, 1.1);
  const soften = makeHP(0.72); // its low-pass side: takes the hiss off the wires
  const stick = makeBP(2600, 0.8);
  // the wires touch the head again a moment later: a short comb, a little colour
  const echo = new Float32Array(Math.round(0.0017 * SR));
  let follow = 0;
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const h = head[k] * Math.min(1, t / 0.0004);
    follow += 0.05 * (Math.abs(h) - follow);
    const r = rnd() + 0.42 * echo[k % echo.length];
    echo[k % echo.length] = r;
    const rattle = 0.45 + 0.55 * Math.abs(Math.sin(2 * Math.PI * f0 * t));
    const buzz = 1.25 * low(r) + 1.15 * mid(r) + 0.6 * high(r);
    const wires = (buzz - soften(buzz))
      * ((0.9 * Math.exp(-t / 0.024) + 0.16 * Math.exp(-t / 0.05)) * rattle * Math.min(1, 0.2 + t / 0.001) + 0.3 * follow);
    out[k] = Math.tanh(1.8 * (0.36 * h + 1.3 * wires + 1.5 * stick(rnd()) * Math.exp(-t / 0.0025)));
  }
  return out;
}

const secs = (s: number) => Math.max(1, Math.floor(s * SR));

/** Strikes kept per drum: enough that a repeated hat is not a copy of itself. */
const TAKES = 3;
const takes = new Map<number, { bufs: Float32Array[]; next: number }>();

/**
 * Render a GM drum note. Returns the hit (its own length/decay — the MIDI note
 * duration is ignored, as a drum rings for as long as it physically rings).
 *
 * Ringing a cymbal's modes costs milliseconds, too much to redo on every hit in
 * a live block, so each drum is struck TAKES times and those strikes are reused
 * in turn. Call `prepareDrums` first to pay for them before playback.
 */
export function renderDrum(note: number, velocity: number): Float32Array {
  const bank = drumBank(note);
  const g = (velocity / 127) ** 1.2;
  const out = bank.bufs[bank.next].map((x) => x * g);
  bank.next = (bank.next + 1) % TAKES;
  return out;
}

/** Strike every drum in `notes` ahead of time. */
export function prepareDrums(notes: Iterable<number>): void {
  for (const note of new Set(notes)) drumBank(note);
}

function drumBank(note: number) {
  let bank = takes.get(note);
  if (!bank) {
    bank = { bufs: Array.from({ length: TAKES }, () => strike(note)), next: 0 };
    takes.set(note, bank);
  }
  return bank;
}

/** One full-velocity strike of a GM drum. */
function strike(note: number): Float32Array {
  let buf: Float32Array;
  let gain = 1;

  switch (note) {
    case 35: // Acoustic Bass Drum
    case 36: {
      // Bass Drum: a sub "thump" (pitch-dropping sine) LAYERED with a short
      // band-passed "beater click" ~2.8kHz — the click is what makes a kick read
      // as a real drum being struck rather than a synth boom.
      const n = secs(0.13);
      const sub = thump(n, 155, 62, 0.022, 0.08, 0);
      const bp = makeBP(2800, 0.8);
      buf = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const click = k < secs(0.012) ? bp(rnd()) * Math.exp(-(k / SR) / 0.004) : 0;
        buf[k] = sub[k] + 0.5 * click;
      }
      gain = 0.6;
      break;
    }
    case 37: // Side Stick
      buf = thump(secs(0.06), 1800, 1200, 0.004, 0.03, 1.2);
      gain = 0.7;
      break;
    case 38: // Acoustic Snare
    case 40: // Electric Snare
      buf = snare(secs(0.24));
      gain = 0.42;
      break;
    case 39: {
      // Hand Clap: a few quick noise bursts
      const n = secs(0.18);
      buf = new Float32Array(n);
      const hp = makeHP(0.4);
      for (let k = 0; k < n; k++) {
        const t = k / SR;
        const burst = t < 0.02 || (t > 0.01 && t < 0.03) || (t > 0.02 && t < 0.045);
        buf[k] = hp(rnd()) * Math.exp(-t / 0.05) * (burst ? 1 : 0.5);
      }
      gain = 0.9;
      break;
    }
    case 42: // Closed Hi-Hat
    case 44: // Pedal Hi-Hat
      buf = hiHat(secs(0.14), 0.03);
      gain = 0.097;
      break;
    case 46: // Open Hi-Hat
      buf = hiHat(secs(0.6), 0.13);
      gain = 0.113;
      break;
    case 49: // Crash 1
    case 57: // Crash 2
      buf = crashCymbal(secs(1.7), 480, 0.95, 0.14);
      gain = 0.127;
      break;
    case 52: // Chinese — trashier: more noise, shorter
      buf = crashCymbal(secs(1.0), 620, 0.55, 0.3);
      gain = 0.127;
      break;
    case 55: // Splash — small, quick
      buf = crashCymbal(secs(0.6), 760, 0.32, 0.14);
      gain = 0.127;
      break;
    case 51: // Ride
    case 59:
      buf = rideCymbal(secs(0.9), [[2930, 0.06, 0.09], [4180, 0.055, 0.08], [5370, 0.05, 0.07], [7110, 0.04, 0.05]], 0.35);
      gain = 0.102;
      break;
    case 53: // Ride Bell — more ting, less wash
      buf = rideCymbal(secs(0.9), [[1350, 0.08, 0.12], [2000, 0.1, 0.14], [3430, 0.09, 0.11], [4960, 0.07, 0.08]], 0.28);
      gain = 0.16;
      break;
    case 54: // Tambourine
      buf = noiseBurst(secs(0.15), 0.06, 0.85);
      gain = 0.5;
      break;
    case 56: {
      // Cowbell: two square-ish tones
      const n = secs(0.25);
      buf = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const t = k / SR;
        const s = Math.sign(Math.sin(2 * Math.PI * 540 * t)) + Math.sign(Math.sin(2 * Math.PI * 800 * t));
        buf[k] = 0.3 * s * Math.exp(-t / 0.1);
      }
      gain = 0.55;
      break;
    }
    default: {
      // Toms (41-50) and everything else: a pitched thump tuned by note number.
      if (note >= 41 && note <= 50) {
        const f = 90 * 2 ** ((note - 43) / 12); // higher note number -> higher tom
        buf = thump(secs(0.3), f * 1.8, f, 0.04, 0.18, 0.2);
        gain = 1.0;
      } else {
        // unknown percussion: a short bright click
        buf = noiseBurst(secs(0.08), 0.04, 0.6);
        gain = 0.5;
      }
    }
  }

  const g = gain * 0.6;
  const fade = 200; // ends on silence even when the ring outlasts the buffer
  for (let k = 0; k < buf.length; k++) buf[k] *= g * Math.min(1, (buf.length - k) / fade);
  return buf;
}
