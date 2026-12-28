/**
 * gm.ts — map the 128 General MIDI instruments onto our synth engines.
 *
 * The palette is small (additive / FM / subtractive / Karplus-Strong / formant),
 * so these are impressions, not samples: a plucked KS string for guitars, a
 * decaying FM tone for pianos and bells, a filtered unison saw for strings and
 * pads, a steady FM voice for organs and reeds, near-sine for flutes. Grouped by
 * the 16 GM families (each 8 programs), with a few per-instrument overrides.
 */

import type { FmConfig, SubConfig, KsConfig, FormantConfig, Harmonic, SympatheticVoice, AmpConfig } from "./synth.ts";

/** The timbre half of RenderOptions — one instrument's voice. */
export interface Voice {
  attack: number;
  release: number;
  gain: number; // per-instrument level (basses loud, flutes soft)
  foldAbove?: number; // fold notes above this MIDI pitch down an octave
  harmonics?: Harmonic[];
  fm?: FmConfig;
  sub?: SubConfig;
  ks?: KsConfig;
  formant?: FormantConfig;
  sympathetic?: SympatheticVoice;
  amp?: AmpConfig;
}

const fm = (ratio: number, index: number, decay: number, sustain: number): FmConfig => ({ ratio, index, decay, sustain });
const sub = (wave: "saw" | "square", cutoff: number, resonance: number, envAmount: number, envDecay: number, detune: number, voices: number, drive = 1): SubConfig => ({ wave, cutoff, resonance, envAmount, envDecay, detune, voices, drive });
const ks = (decay: number, damping: number, body = 0, stiffness = 0, pick = 0, tone = 1, extra?: Partial<KsConfig>): KsConfig => ({ decay, damping, body, stiffness, pick, tone, ...extra });
const symp = (strings: number[], feedback: number, damping: number, mix: number): SympatheticVoice => ({ strings, feedback, damping, mix });
const cab = (drive: number, presence: number, cabLow: number, level: number): AmpConfig => ({ drive, presence, cabLow, level });
const GTR_STRINGS = [40, 45, 50, 55, 59, 64]; // guitar open strings E2 A2 D3 G3 B3 E4

// --- family defaults (program >> 3 selects the family) ---
const FAMILY: Voice[] = [
  // 0  Piano — struck, bright decaying FM (Rhodes-ish)
  { attack: 0.004, release: 0.08, gain: 0.9, fm: fm(1, 6, 0.5, 0) },
  // 1  Chromatic percussion — inharmonic FM bell, long ring
  { attack: 0.003, release: 0.15, gain: 0.8, fm: fm(3.5, 6, 1.2, 0) },
  // 2  Organ — additive DRAWBARS (Hammond is sines at 8'/5⅓'/4'/2⅔'/2'…), which
  //     is richer and cuts through a mix far better than a thin FM sine did.
  { attack: 0.015, release: 0.05, gain: 0.95, foldAbove: 81, harmonics: [{ multiple: 2, amp: 0.6 }, { multiple: 3, amp: 0.35 }, { multiple: 4, amp: 0.45 }, { multiple: 6, amp: 0.2 }] },
  // 3  Guitar — plucked Karplus-Strong string. (damping 1.0 -> the averager's
  //     bEff 0.5, i.e. the old code's darkest point at b=0.5, preserved after the
  //     damping-monotonicity fix that halved the knob's mapping.)
  { attack: 0.003, release: 0.08, gain: 0.95, ks: ks(0.996, 1.0) },
  // 4  Bass — low filtered saw, quick filter env
  { attack: 0.005, release: 0.06, gain: 1.1, sub: sub("saw", 500, 0.3, 900, 0.12, 0, 1) },
  // 5  Strings — bowed: unison saw through a slow filter. (gain raised: the low
  //     cutoff sheds a lot of the saw's energy, so a bowed string reads quiet.)
  { attack: 0.06, release: 0.15, gain: 1.35, sub: sub("saw", 1500, 0.12, 1000, 0.6, 12, 4) },
  // 6  Ensemble — thicker unison strings / pad (gain raised, same reason as strings)
  { attack: 0.08, release: 0.2, gain: 1.3, sub: sub("saw", 1300, 0.1, 900, 0.8, 16, 5) },
  // 7  Brass — analog "brass" patch: a sawtooth through a resonant low-pass whose
  //     cutoff BLOOMS on the attack (fc = cutoff + envAmount·e^-t) then settles to
  //     a warm body, with a touch of drive for the buzzy edge and 2 detuned voices
  //     for section width. Far warmer/more brass-like than the old cheesy high-index
  //     FM. (envAmount is the bloom depth; resonance sets the ~1.5 kHz brass formant.)
  { attack: 0.02, release: 0.09, gain: 0.95, sub: sub("saw", 1250, 0.34, 2200, 0.08, 7, 2, 1.35) },
  // 8  Reed — sax/oboe: a reedier filtered saw with a stronger resonant formant (the
  //     nasal "honk") and a gentler bloom than brass. (Clarinet is an odd-harmonic
  //     additive override; flutes are family 9.)
  { attack: 0.03, release: 0.09, gain: 0.9, sub: sub("saw", 1050, 0.44, 1500, 0.13, 5, 2, 1.18) },
  // 9  Pipe — near sine (flute), a touch of 2nd/3rd harmonic. Gain raised: a
  //     near-sine has little RMS for its peak, so it read far too quiet.
  { attack: 0.04, release: 0.08, gain: 1.25, harmonics: [{ multiple: 2, amp: 0.12 }, { multiple: 3, amp: 0.05 }] },
  // 10 Synth lead — bright saw lead
  { attack: 0.005, release: 0.06, gain: 0.85, sub: sub("saw", 2200, 0.35, 1500, 0.3, 6, 2) },
  // 11 Synth pad — slow, wide, dark (gain raised: dark low-cutoff pad reads quiet)
  { attack: 0.2, release: 0.3, gain: 1.2, sub: sub("saw", 900, 0.15, 700, 1.2, 18, 5) },
  // 12 Synth effects — evolving FM
  { attack: 0.1, release: 0.2, gain: 0.6, fm: fm(2.5, 5, 1.5, 0.4) },
  // 13 Ethnic — plucked (sitar/banjo/koto), brighter string. (damping doubled
  //     0.35->0.70 to preserve timbre after the damping-mapping fix.)
  { attack: 0.003, release: 0.08, gain: 0.9, ks: ks(0.994, 0.7) },
  // 14 Percussive — short FM bell / mallet
  { attack: 0.002, release: 0.1, gain: 0.8, fm: fm(3, 5, 0.35, 0) },
  // 15 Sound effects — best-effort noisy sub
  { attack: 0.05, release: 0.1, gain: 0.5, sub: sub("saw", 1200, 0.5, 2000, 0.4, 20, 3) },
];

/** Per-program overrides where the family default misses badly. */
const OVERRIDE: Record<number, Voice> = {
  // Acoustic Grand — a fuller, more resonant piano: 3 slightly-detuned unison
  // strings (beating/chorus) with a bigger soundboard body, harder=brighter,
  // felt-hammer tick, PLUS a sympathetic-string bank tuned to octaves & fifths
  // across the range — the undamped strings of a real piano ring in sympathy with
  // whatever you play, which is most of what makes an acoustic grand sound alive.
  // Acoustic Grand — hammered-KS piano. The "elastic/rubber-band" artifact came
  // from stacking the base `damping` averager AND the loopCut one-pole, which
  // collapses the highs too fast (a bright->dull filter-sweep snap). Fix: DECOUPLE
  // them — low base damping (0.32) + a gentler loop cut (9 kHz) shape the tone
  // gradually, a DARK excitation (tone 0.4) keeps it warm without a cutting edge,
  // no dispersion (that was the sproing), and a strong short strike transient
  // (pluckNoise 0.14 + a ~1.5ms attack) reads as a hammer, not a pluck. Sympathetic
  // ring + soundboard body fill it out. (Chosen by ear from an A/B; realism ceiling
  // still applies — KS is a plucked model, so this is a warm impression, not a Steinway.)
  0: { attack: 0.0015, release: 0.3, gain: 0.85, ks: ks(0.9972, 0.32, 0.62, 0, 0.14, 0.4, { strings: 2, spread: 3, velBright: 0.5, pluckNoise: 0.14, loopCut: 9000, hfTrack: 1 }), sympathetic: symp([24, 31, 36, 43, 48, 55, 60, 67, 72, 79], 0.86, 0.24, 0.45) },
  // Bright Piano — a brighter, more forward sibling on the same hammered model:
  // higher loop cut (13 kHz) + brighter source tone/velBright, a touch less body.
  1: { attack: 0.0015, release: 0.28, gain: 0.85, ks: ks(0.9972, 0.32, 0.55, 0, 0.14, 0.52, { strings: 2, spread: 3, velBright: 0.6, pluckNoise: 0.14, loopCut: 13000, hfTrack: 1 }), sympathetic: symp([24, 31, 36, 43, 48, 55, 60, 67, 72, 79], 0.86, 0.26, 0.4) },
  16: { attack: 0.012, release: 0.05, gain: 1.0, foldAbove: 81, harmonics: [{ multiple: 2, amp: 0.7 }, { multiple: 3, amp: 0.4 }, { multiple: 4, amp: 0.5 }, { multiple: 6, amp: 0.25 }, { multiple: 8, amp: 0.15 }] }, // Drawbar Organ — full registration
  // Percussive Organ — this arrangement doubles it high (C6-E6); the 6'/8' drawbars
  // there scream past 8kHz and bury the mix, so keep it low and drop the top ranks.
  17: { attack: 0.006, release: 0.05, gain: 0.6, foldAbove: 81, harmonics: [{ multiple: 2, amp: 0.5 }, { multiple: 3, amp: 0.28 }, { multiple: 4, amp: 0.2 }] },
  // Vibraphone — mellow struck metal bar: low-index FM at the 4:1 (2-octave) bar
  // overtone, so a gentle bell-like attack settles to a warm fundamental and rings.
  // Was the metallic-family FM (fm 3.5/index 6) — a high, cutting inharmonic tone.
  11: { attack: 0.006, release: 0.3, gain: 0.72, fm: fm(4, 1.1, 1.3, 0) }, // Vibraphone — soft, warm, long ring (not shrill)
  // Marimba — warm WOODEN bar: low-index FM at the 3:1 ratio (an upper sideband on
  // the tuned 4:1 bar overtone) with a fast index decay, so a soft mallet attack
  // mellows quickly to a fundamental-dominant tone. Was the metallic-family FM.
  12: { attack: 0.002, release: 0.12, gain: 0.9, fm: fm(3, 2, 0.2, 0) }, // Marimba — soft, rounded, quick-ish decay (not metallic)
  29: { attack: 0.005, release: 0.16, gain: 0.9, ks: ks(0.998, 0.34, 0.06, 0.06, 0.13, 0.62), amp: cab(3, 0.6, 4300, 1.0) }, // Overdrive Guitar — KS string driven through the amp
  19: { attack: 0.05, release: 0.12, gain: 0.85, foldAbove: 81, harmonics: [{ multiple: 2, amp: 0.5 }, { multiple: 3, amp: 0.3 }, { multiple: 4, amp: 0.5 }, { multiple: 5, amp: 0.25 }, { multiple: 8, amp: 0.2 }] }, // Church Organ — fuller, principal ranks
  30: { attack: 0.004, release: 0.2, gain: 0.9, ks: ks(0.999, 0.3, 0.05, 0.05, 0.1, 0.72), amp: cab(6, 0.75, 3800, 0.85) }, // Distortion Guitar — KS string, high amp drive
  // Finger Bass — matched to the record's measured bass: rounded (h2~0.5, fast
  // harmonic rolloff) and plucked (decays to ~0.2 sustain over ~0.3s).
  // Finger Bass — a 40-80 Hz fundamental (this bass drops to ~41 Hz) is nearly
  // inaudible on normal speakers and heavily de-weighted by the ear, so lift the
  // level AND raise the FM index + sustain so the pitch reads through its upper
  // harmonics (which sit in the reproducible range) instead of a buried fundamental.
  33: { attack: 0.006, release: 0.05, gain: 1.95, fm: fm(1, 4.0, 0.3, 0.44) },
  // Fretless Bass — a bass IS a plucked string, so use Karplus-Strong: it decays
  // naturally (no drone, unlike the sustaining sub family default). Voiced soft and
  // round for the fretless "mwah": soft finger pluck (tone 0.4, pick 0.3 mid-string),
  // moderate damping rolling off the highs into a singing tone, a long low ring
  // (decay 0.9975), a touch of body, a slightly slower/softer attack than a picked bass.
  35: { attack: 0.018, release: 0.1, gain: 1.4, ks: ks(0.99, 1.0, 0, 0, 0.4, 0.2, { loopCut: 1200 }) }, // Fretless Bass — Extended-KS loop loss (freq-dependent damping): bright pluck settles to a round low tone, decays like a real string (no sitar)
  38: { attack: 0.004, release: 0.05, gain: 1.15, sub: sub("saw", 700, 0.5, 1400, 0.12, 0, 1) }, // Synth Bass 1
  45: { attack: 0.003, release: 0.08, gain: 0.85, ks: ks(0.99, 0.8, 0.12, 0.16, 0.25, 0.55, { pluck: "pizzicato" }) }, // Pizzicato Strings — plucked, bodied (damping 0.4->0.8 preserves tone after the mapping fix)
  105: { attack: 0.003, release: 0.08, gain: 0.9, ks: ks(0.994, 0.7, 0, 0, 0, 1, { pluck: "banjo" }) }, // Banjo — the family default, plus its own pluck
  46: { attack: 0.003, release: 0.2, gain: 0.85, ks: ks(0.998, 0.7, 0.2, 0.1, 0.22, 0.62, { pluck: "harp" }), sympathetic: symp([36, 41, 43, 45, 48, 50, 52, 55, 57, 60, 64, 67], 0.72, 0.25, 0.22) }, // Orchestral Harp — resonant string (damping 0.35->0.70 preserved)
  52: { attack: 0.08, release: 0.2, gain: 0.7, formant: { vowel: "a", voices: 4, detune: 12 } }, // Choir Aahs
  53: { attack: 0.08, release: 0.2, gain: 0.7, formant: { vowel: "o", voices: 4, detune: 14 } }, // Voice Oohs
  71: { attack: 0.03, release: 0.08, gain: 0.75, harmonics: [{ multiple: 3, amp: 0.4 }, { multiple: 5, amp: 0.2 }, { multiple: 7, amp: 0.1 }] }, // Clarinet — odd harmonics
  73: { attack: 0.05, release: 0.08, gain: 1.35, harmonics: [{ multiple: 2, amp: 0.14 }, { multiple: 3, amp: 0.06 }] }, // Flute — nearly pure, but louder + a little body (was near-inaudible)
  // Rain (FX 1) — an airy, detuned shimmer WASH, not the metallic inharmonic FM the
  // synth-effects family default gave (which read as weird and near-inaudible). High
  // cutoff + wide-detuned saws for a light-rain/wind-chime shimmer; a moderate attack
  // so the short high notes still speak (the Venus arrangement plays it as a prominent
  // B4-F#5 melodic line, 0.1-0.46s notes), and a long-ish release for an ambient tail.
  96: { attack: 0.03, release: 0.55, gain: 1.35, sub: sub("saw", 4500, 0.18, 1600, 0.45, 21, 6) }, // Rain — airy detuned shimmer wash
  // Atmosphere (FX 4) — a soft, dark, slowly-evolving PAD, not the metallic FM
  // that read as a sitar. Wide detuned saws through a low cutoff, slow attack.
  99: { attack: 0.08, release: 0.6, gain: 1.7, sub: sub("saw", 700, 0.12, 500, 2.0, 22, 5) },
  // Guitar family on the resonant-string model, deliberately differentiated and
  // re-voiced for the fixed (now monotonic) damping. Measured spectral centroid
  // spreads them clearly: nylon ~1250 Hz (warmest/roundest) < steel ~2200 < clean
  // ~2810 (brightest); steel & nylon each carry a loop-loss (loopCut) so their
  // highs decay like a real string — rounder tails, not cutting. Jazz is the dark
  // mellow archtop, muted the short palm-mute.
  24: { attack: 0.025, release: 0.16, gain: 0.95, ks: ks(0.994, 0.96, 0.66, 0.02, 0.36, 0.15, { pluck: "nylon", loopCut: 5000 }), sympathetic: symp(GTR_STRINGS, 0.5, 0.45, 0.1) }, // Nylon Guitar — round MELLOW nylon: soft finger pluck; loopCut lowered 12k->5k so the bright highs actually decay fast (was too bright/aggressive), warm & bodied, mid-string
  25: { attack: 0.019, release: 0.18, gain: 0.9, ks: ks(0.9975, 0.4, 0.26, 0.05, 0.4, 0.5, { pluck: "steel", loopCut: 16000 }), sympathetic: symp(GTR_STRINGS, 0.5, 0.36, 0.16) }, // Steel Guitar — bright steel-string, de-clawed: low stiffness (no metallic zing) + softer tone + gentle loop-loss tail so it's not cutting; still clearly brighter than the nylon
  26: { attack: 0.012, release: 0.16, gain: 0.9, ks: ks(0.9965, 0.62, 0.3, 0.05, 0.3, 0.42), amp: cab(1.15, 0.25, 3600, 1.05) }, // Jazz Guitar — mellow hollow-body archtop through a warm, dark cab (was falling through to the generic guitar, identical to Muted)
  27: { attack: 0.022, release: 0.16, gain: 0.9, ks: ks(0.996, 0.5, 0.1, 0.02, 0.26, 0.5, { strings: 2, spread: 4, pluckNoise: 0.14 }), sympathetic: symp(GTR_STRINGS, 0.55, 0.35, 0.18), amp: cab(1.4, 0.7, 4500, 1.15) }, // Clean Guitar — electric; 2 strings +4c beating + pick-contact noise for a live vibrating-string feel (not synthy)
  28: { attack: 0.004, release: 0.06, gain: 0.9, ks: ks(0.972, 0.85, 0.08, 0, 0.2, 0.3, { loopCut: 2200, releaseDamp: 0.4 }) }, // Muted Guitar — palm-muted: short/choked decay; Extended-KS loop loss (loopCut) rounds the tone so it thumps instead of buzzing like a sitar
  80: { attack: 0.005, release: 0.06, gain: 0.8, sub: sub("square", 2200, 0.3, 1400, 0.3, 4, 2) }, // Square Lead
};

/** The voice for a GM program number (0..127). */
export function gmVoice(program: number): Voice {
  return OVERRIDE[program] ?? FAMILY[program >> 3];
}

/** GM instrument names, for logging. */
/** Transistor combo organ (1960s): bright, reedy, instant attack. Use as a voice override, ideally through a driven amplifier (see effects.ts). */
export const COMBO_ORGAN: Voice = { attack: 0.006, release: 0.05, gain: 0.8, harmonics: [{ multiple: 2, amp: 0.75 }, { multiple: 3, amp: 0.4 }, { multiple: 4, amp: 0.55 }, { multiple: 5, amp: 0.12 }, { multiple: 6, amp: 0.25 }, { multiple: 8, amp: 0.3 }] };

export const GM_NAMES = [
  "Acoustic Grand", "Bright Piano", "Electric Grand", "Honky-tonk", "E.Piano 1", "E.Piano 2", "Harpsichord", "Clavi",
  "Celesta", "Glockenspiel", "Music Box", "Vibraphone", "Marimba", "Xylophone", "Tubular Bells", "Dulcimer",
  "Drawbar Organ", "Perc Organ", "Rock Organ", "Church Organ", "Reed Organ", "Accordion", "Harmonica", "Tango Accordion",
  "Nylon Guitar", "Steel Guitar", "Jazz Guitar", "Clean Guitar", "Muted Guitar", "Overdrive Gtr", "Distortion Gtr", "Gtr Harmonics",
  "Acoustic Bass", "Finger Bass", "Pick Bass", "Fretless Bass", "Slap Bass 1", "Slap Bass 2", "Synth Bass 1", "Synth Bass 2",
  "Violin", "Viola", "Cello", "Contrabass", "Tremolo Str", "Pizzicato Str", "Orchestral Harp", "Timpani",
  "String Ens 1", "String Ens 2", "Synth Str 1", "Synth Str 2", "Choir Aahs", "Voice Oohs", "Synth Voice", "Orchestra Hit",
  "Trumpet", "Trombone", "Tuba", "Muted Trumpet", "French Horn", "Brass Section", "Synth Brass 1", "Synth Brass 2",
  "Soprano Sax", "Alto Sax", "Tenor Sax", "Baritone Sax", "Oboe", "English Horn", "Bassoon", "Clarinet",
  "Piccolo", "Flute", "Recorder", "Pan Flute", "Blown Bottle", "Shakuhachi", "Whistle", "Ocarina",
  "Square Lead", "Saw Lead", "Calliope", "Chiff Lead", "Charang", "Voice Lead", "Fifths Lead", "Bass+Lead",
  "New Age Pad", "Warm Pad", "Polysynth Pad", "Choir Pad", "Bowed Pad", "Metallic Pad", "Halo Pad", "Sweep Pad",
  "Rain", "Soundtrack", "Crystal", "Atmosphere", "Brightness", "Goblins", "Echoes", "Sci-Fi",
  "Sitar", "Banjo", "Shamisen", "Koto", "Kalimba", "Bagpipe", "Fiddle", "Shanai",
  "Tinkle Bell", "Agogo", "Steel Drums", "Woodblock", "Taiko", "Melodic Tom", "Synth Drum", "Reverse Cymbal",
  "Gtr Fret Noise", "Breath Noise", "Seashore", "Bird Tweet", "Telephone", "Helicopter", "Applause", "Gunshot",
];
