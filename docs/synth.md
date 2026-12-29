# synth.ts — the music synthesiser

Five engines, all summed by a trivial additive mixer into one buffer and written
straight to a 16-bit WAV. Pick a voice with `--voice <name>` (which selects its
engine automatically), or select an engine directly and turn its knobs.

Engine precedence when several are implied: **ks → formant → sub → fm → additive**.

## Engines

### 1. Additive (default)
Fundamental sine plus harmonic partials, phase-accumulated.

- `--sine` — pure sine, no harmonics
- `--harmonics "3:0.3,5:0.15"` — extra partials as `multiple:gain`

The default (`3:0.3,5:0.15`) sounds like an organ, and that's not a coincidence:
a Hammond drawbar organ *is* a handful of sines at harmonic ratios. Odd-only
harmonics read as hollow/reedy; a static mix with no decay reads as sustained.

### 2. FM (2-operator)
A carrier sine phase-modulated by a modulator sine:

```
out(t) = sin(wc·t + I(t)·sin(ratio·wc·t))
I(t)   = index · (sustain + (1−sustain)·e^(−t/decay))
```

`sustain` is the whole trick: **0** = the index decays to nothing, so the note
starts bright and mellows to a pure tone (a *struck* sound — Rhodes, bell);
**1** = the index holds, giving a steady spectrum (a *sustained* sound — organ).
`ratio` sets the character: integers → harmonic/tonal, non-integers → clangy.

- Voices: `rhodes`, `organ`, `brass`, `bell`
- Knobs: `--fm-ratio`, `--fm-index`, `--fm-decay`, `--fm-sustain`

### 3. Subtractive
Band-limited saw/square (polyBLEP anti-aliasing) → resonant low-pass whose
cutoff is swept by an envelope → optional unison detune. The filter sweep *is*
the sound; the amp envelope stays flat.

- Voices: `pluck`, `acid`, `strings`
- Knobs: `--wave saw|square`, `--cutoff`, `--res`, `--env`, `--env-decay`, `--detune`, `--unison`

The filter is a Chamberlin state-variable (cheap, modulatable per sample, stable
below SR/6 — hence the clamp).

### 4. Formant / vocal
A saw through three band-pass resonators parked at vowel formants. Same idea as
`voice.ts` but crude — this is the toy version that motivated the real one.

- Voices: `vox`, `choir`, `talk`
- Knobs: `--vowel a|e|i|o|u` (or a morph: `a>o`), `--choir N`, `--detune`

### 5. Karplus–Strong
A delay line one period long, filled with noise, then repeatedly low-passed and
fed back. The noise physically decays into a pitched tone, like a real string.
No oscillator, no spectrum specified — the sound emerges from the model.

- Voices: `string`, `harp`, `mute`
- Knobs: `--ks-decay` (sustain), `--ks-damping` (brightness)

Electric strings: `pluck: "pickedBass"` is a bass played with a pick, and
`pluck: "cleanElectric"` a clean guitar heard through its magnetic pickup
(`pickup`), which follows the speed of the string and so keeps its high partials.

#### Three qualities for plucked strings

`--gm --strings light|medium|rich` ([`strings.ts`](../strings.ts)) changes how the
nylon and steel guitars, banjo, pizzicato and harp are played. `light` is the
default and is the engine above, untouched.

| Element | Quality | What you hear | Cost |
|---|---|---|---|
| Body folded into the pluck | medium | wood instead of a bare string: the biggest change | none per sample; it replaces ten filters |
| Plucking point | medium | hollow or round, a comb over the partials | none per sample |
| Loss by frequency | medium | highs die first, lows ring | one one-pole, already there |
| Finger or pick | medium | soft or bright attack; two strengths | none per sample |
| Stiffness | medium | slightly stretched partials | one all-pass, already there |
| Hand stopping the string | medium | a short stop instead of a fade | none |
| Second direction of vibration | rich | slow beating, a longer tail | one more string loop |
| Open strings answering | rich | a faint halo on related notes | up to two more loops |

The offline renderer uses it; the live web player still plays `light`.

## Effects

| Effect | Enable | Knobs (defaults) |
|---|---|---|
| Vibrato (pitch LFO) | `--vibrato` | `--vib-rate 5.5`, `--vib-depth 25` (cents) |
| Sympathetic resonance | `--sympathetic` | `--symp-feedback 0.9`, `--symp-damping 0.5`, `--symp-couple 0.03`, `--symp-mix 0.35` |
| Delay | `--delay` | `--delay-time 0.3`, `--delay-fb 0.35`, `--delay-mix 0.3` |
| Reverb (Schroeder) | `--reverb` | `--reverb-room 0.7`, `--reverb-mix 0.3` |
| Stereo | `--stereo` | ping-pong delay + decorrelated L/R reverb |

### Effects for one instrument

[`effects.ts`](../effects.ts) holds chorus, flanger, driven amplifier, echo and
room, all computed. Each works in place on stereo blocks of any size, with fixed
memory. Give an instrument its own chain with `partEffects` (stereo render only):

```ts
renderStereo(song, { ...DEFAULT_OPTS, gm: true, drums: true, partEffects: { "1:0": EFFECT_PRESETS.shimmeringGuitar(140) } });
```

Drums never go through them. The room is the costliest effect: when computing
time matters, share one between instruments. The web player does not use this
module yet. `COMBO_ORGAN` in `gm.ts` is the 1960s organ meant for `drivenOrgan`.

### Sympathetic resonance

A bank of tuned feedback combs — one "string" per pitch class **in the song**,
across two octaves. Untouched strings ring when the music hits their pitch, like
a piano with the pedal down.

Three things make it more than a pitched reverb:

- **Tuned in key.** The frequencies come from the song's own notes. A chromatic
  bank rings against every dissonance and turns to mush.
- **Excitation coupling.** The strings are driven by the signal's *transients*
  (an onset gate: fast envelope − slow envelope), not the sustained tone. A real
  string is set going by the attack, then rings on its own.
- **String coupling** (`--symp-couple`). Each string bleeds energy into its
  octave- and fifth-related neighbours, so striking one wakes its partners. A
  `tanh` in the loop models string saturation *and* keeps the coupled feedback
  network unconditionally stable.

Level is decoupled from character: the wet is scaled so its peak is
`mix × dry-peak`, so `feedback`/`couple` change the ring's *length*, never the
volume balance. (See findings — this took three attempts.)

### Master gain

One static, purely linear gain per render:

```
g = min(0.9/dryPeak, 0.99/fullMixPeak)
```

Aim the melody at 0.9; back off only if the finished mix would clip. No limiter,
no compressor, so nothing can distort or pump. The no-effects path is
bit-identical to plain peak normalisation.

## Envelope

Linear attack/release (`--attack ms`, `--release ms`, default 5/30). Short =
crisp/staccato, long = pad-like, zero = audible clicks on every note.

## Drums

With `--drums`, channel 9 plays a synthesized acoustic kit covering GM notes 35–81.
A struck object is a crowd of resonances set off by one blow, so every instrument
is a list of modes, each with its own frequency, level and decay:

- `drumModes.ts` turns such a list into sound. A few modes run as recurrences; the
  hundreds of slow modes of a cymbal are written into overlapping spectra, about
  ten times cheaper.
- `drumKit.ts` describes the instruments. Skins ring on membrane modes and slide
  down in pitch; the snare's wires are simulated springs that only tick when the
  head throws them; a harder blow is brighter, not just louder.
- `acousticDrums.ts` (`strikeTable`) is a second model, closer to recorded drums: the
  skin's few low modes, and above them dense noise whose level in 13 bands follows the
  strike moment by moment. The body is the same at every strike, the attack and the
  wires are new. The wires answer about ten milliseconds after the stick, as in
  Torin, Hamilton and Bilbao's simulation (DAFx 2014).
- `drumTables.ts` holds its numbers (levels and durations, no sound), fitted on CC0
  recordings: Virtuosity Drums, Big Rusty Drums, VCSL claps.
- `struckPartials.ts` (`strikeMeasured`) is the third model, for a big rock kit: 44 to 200
  modes per drum, each with its own pitch, level, fall and phase, and noise that follows
  the real strike from its first half millisecond. The phases matter: added up, the modes
  give the first push of the stick. Hard strikes come within 1.1 to 3.1 dB of the real
  ones (band by band, moment by moment), where two real strikes differ by 0.6 to 1.5 dB.
  Soft ones are only a colour change: 2.4 to 8 dB. Nothing is clipped and there is no room.
- `rockKitTables.ts` holds its numbers (no sound), read on strikes of *Naked Drums* by
  Wilkinson Audio, [CC BY 4.0](https://github.com/sfzinstruments/WilkinsonAudio.NakedDrums).
  Ask for it with `playDrums(hits, seconds, { kit: "rock" })`.
- `drummer.ts` (`playDrums`) plays a whole part offline with these drums and never
  reuses a strike: 8 to 18 ms per strike on a busy PC, about 50 for a crash or a ride
  (rock kit: 3 to 7 ms, 7 to 54 for the hats and cymbals).
  Live playback still uses `drums.ts`. `fingers: n` turns the clap (39) into finger snaps:
  one resonance near 2.1 kHz that loses 20 dB in about 5 ms, measured on 16 CC0 snaps.
  `own` replaces single drums by measured tables of your own. A table may give a `rise` (seconds,
  0.0015 by default), so that the first sample of a strike is never a step.
- `drums.ts` maps GM notes to instruments and levels, keeps finished strikes for
  reuse (three per drum and per range of velocity), and lets any hi-hat silence
  the open one.

## Brass

`brass.ts` (`playBrass`, `playSection`) computes trumpet, trombone and saxophone:
the harder a note is blown the more harmonics it has, it slides up into its pitch,
breathes and wavers, and players in a section are slightly apart. Offline only.

## Organ

`organ.ts` (`playOrgan`) computes two electric organs. Keys are switches: full level at
once, no velocity, steady until released, all notes sharing free-running generators.
`tonewheel` adds one sine per drawbar with foldback, leakage between wheels, nine
contacts closing at slightly different moments (the click) and optional percussion.
`transistor` divides square waves by octaves through one fixed filter; its spectrum was
compared with a CC0 Unitra B-11 (Caveman Cosmonaut). `scannerChorus` and
`rotarySpeaker` follow. Offline only.

## Strings, sections and winds from measured partials

`pluckedPartials.ts` (`playPlucked`) computes electric basses, a clean guitar and pizzicato one
partial at a time: each has its own level, a two-stage fall and slow beating, and the pick or
finger is one short push heard through a few bands. It must stay a tick: noise lasting some tens
of milliseconds after each note sounds like a small snare drum. `sustainedPartials.ts` (`playSustained`) does the
same for a bowed section, trumpet, trombone and saxophone; every player has its own pitch,
vibrato, entry and seat, in stereo. `stringTables.ts` and `sustainTables.ts` hold the numbers,
fitted on CC0 recordings (Karoryfer Samples, Versilian VSCO 2 CE and VCSL); no sound is stored.

A plucked note can carry a `glide` (the finger slides without a new pluck) and a `swell` (loudness
that follows the hand), both as points in time. `colour` does the same for each partial of one pluck: on a
record, partials 3 to 6 rise and fall by 7 to 10 dB from one pluck to the next, and a guitar without it
sounds like a machine even when every note has the right strength. The `attack` option is the time the string takes to
speak. It is 4 ms by default, with the pick 10 dB softer than measured (`contact: -10`): at 0 a loud, dark
bass starts on a step that is heard as a click.

Median error of a partial's level against real notes the fit never saw: bass 3.8 dB (7.8 for
the picked bass of `strings.ts`), guitar 2.2 dB (6.1 for its clean electric). Cost on a busy
desktop: about 8 ms per second of plucked note, 14 for a section of seven, 5 for a soloist.
Offline only.

`shapedPartials.ts` (`playShaped`) goes one step further: the table gives each partial its own level at
eleven instants after the attack and four after the release, so the timbre changes during the note as on
the real instrument. A `gesture` bends one note, and `shimmer` makes a held sound beat slowly: a real
organ or string machine moves by about 4 dB, and a still one sounds dead. No table is included.

To fit such a table, compare with the recording partial by partial and instant by instant, not on the
average spectrum. Two traps: the floor of the measure must not become sound (dozens of partials at
-55 dB add up to a loud hiss), and the late treble of a plucked note is usually the attack of its neighbour.

## Notes

- 44.1 kHz, mono unless `--stereo`. Always writes `chiptune.wav`.
- GM percussion (channel 9) is left out unless `--drums` is given (see below).
- With no file argument it uses the bundled `songData.ts`.
