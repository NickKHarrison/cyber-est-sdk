# sound2: the sound kit, version 2

`import … from "sound2"`. A small kit of tested sound blocks for EST plugins in AssemblyScript, and two shapes that take a plugin's plumbing away. The browser's builder gives it to every pasted plugin beside sound1 (`GET /playground/templates.json` serves both with the EST library; the compile Worker reads them as files and fetches nothing). It is what Cyber's make-a-plugin prompt teaches a chat assistant since 1.1005.0 (`sdk/docs/ONE_PROMPT.md`). [Sound that holds up](../../docs/SOUND_QUALITY.md) says why its blocks are as they are, and what is still the plugin's own to get right.

## From sound1

Every name sound1 exports is here with the same shape: **a plugin on sound1 builds on sound2 by changing `"sound1"` to `"sound2"`** and nothing else (`sdk/tests/sound2.examples.test.ts` builds sound1's example plugins that way). What changes in the sound (docs/releases/1.1002.0.md has the measurements):

| | sound1 | sound2 |
|---|---|---|
| Saturation | `drive`, `softClip`: memoryless, so a bright loud tone aliases (15 kHz at -1 dBFS: -8 to -28 dBFS of whine) | the same functions, plus the blocks `Drive` and `SoftClip`: four times oversampled, first-order antiderivative anti-aliasing (-51 to -104 dBFS) |
| DC | (no asymmetric curve) | `DcBlock`; `Drive`'s `bias` tilts the curve and takes the DC away |
| Delay lines | read by a straight line between two samples (-3 dB at a quarter of the rate) | cubic Hermite over four (-1.1 dB there): `Delay`, `Echo`, `PingPong`, `Reverb`, `Chorus`, `Flanger` |
| `Compressor` | a hard knee, the gain smoothed as a level | a quadratic soft knee (6 dB), the level and the gain in dB, a sidechain high-pass (90 Hz) |
| `Limiter` | instant, recovers linearly | `gain()` as before, recovering smoothly in dB; made with a lookahead, `process()` brings the gain down over it and the kit reports the delay as the plugin's latency |
| The output | untouched to 0.8, never past 1 | untouched to 1 (0 dBFS), never past 2 (+6 dBFS); `fullHeadroom()` passes it all |

So a plugin moved to sound2 sounds a little different where it used those blocks (cleaner, and an echo or chorus a touch brighter); one that did not (an oscillator into a filter, kept under 0.8) renders bit for bit the same.

The EST library (`"est"`) is still there for anyone who wants it raw: a plugin may import from either, or both.

## The two shapes

You write **one method**, `tick()`, which runs once a sample.

```ts
class MyEffect extends Effect {
  left: Filter = new Filter();
  right: Filter = new Filter();
  tick(): void {                     // the input is in this.l and this.r: leave the output there
    this.l = this.left.lowpass(this.l, param(CUTOFF), param(RESONANCE));
    this.r = this.right.lowpass(this.r, param(CUTOFF), param(RESONANCE));
  }
}

class MyVoice extends Voice {
  osc: Osc = new Osc();
  tick(): f64 {                      // one sample of ONE voice
    this.amp.set(0.01, 0.3, 0.6, param(RELEASE));
    return this.osc.saw(this.hz) * this.velocity;
  }
}
class MySynth extends Instrument<MyVoice> { constructor() { super(8); } }
```

and the export block (`sdk/agents/sound-examples/` has three whole plugins; `sdk/agents/prompt-example/` a fourth with its window):

```ts
export { clap_entry, free } from "sound2";
export function malloc(size: usize): usize {
  if (!isReady()) start(new Descriptor("com.example.my-synth", "My Synth", "Me", "1.0.0"), parameters(), new MySynth());
  return alloc(size);
}
```

## What the kit does, so a plugin cannot forget it

| | |
|---|---|
| The block loop and its events | `process`, `render`, events at their sample. |
| Parameters | `param(ID)` is the value at this sample, glided over 8 ms; a switch (`labels`) is read with `choice(ID)` and never glided. |
| The sample rate | Every block reads it from the kit: times are seconds, frequencies Hz, the same sound at 44.1, 48 and 96 kHz. Buffers are sized once, for 96 kHz, inside a 2.5 MB budget (a plugin's default memory is 4 MB). |
| Notes | The catalogue toolkit's `VoiceAllocator` (`dsp/voices.ts`): an idle voice first, then released, pedal-held, generated, played, the oldest in each; a steal fades the old note out over 3 ms while the new one waits; the sustain pedal; chokes; exactly one NOTE_END a played note. The pitch wheel (±2 semitones) and an optional glide move `this.hz`. |
| A voice always ends | The kit applies the voice's loudness envelope `this.amp` and frees the voice when it has faded: a note cannot hang. Every block of a voice is cleared when its note starts; every `Adsr` in it starts and releases with the note. |
| The tail | Each block knows how long it rings at its settings (`Echo`: its time and feedback; `Reverb`: its decay; `Filter`: its resonance); the kit reports the sum, and an instrument the longest release on top. `ring()` adds seconds for a feedback loop you built yourself from `Delay`. |
| Nothing past the tail, nothing while silent | Once the input (or the last voice) has been silent for the reported tail, the output fades over 5 ms, the blocks are cleared and the plugin sleeps: `tick()` is not called until sound returns. So a render never cuts a tail the plugin did not report, and silence costs nothing. |
| Tiny numbers | Every state that feeds itself is set to 0 below 1e-20. |
| The output | Untouched up to 1 (0 dBFS), bent smoothly above (`1 + tanh(x − 1)`, its slope continuous at 1), never past 2 (+6 dBFS). `fullHeadroom()`, called once in `malloc` before `start`, passes it untouched (the host still holds it within ±4). A sample that is not a number, or 64 and over, becomes 0 and clears the blocks. Voices are mixed at -12 dB each. |
| Latency | The sum of what the blocks delay the sound by (only a `Limiter` made with a lookahead does), fixed once prepared: the host lines the track up by it. |
| State | The parameters (the EST library saves them). |

Do not override `activate`, `reset`, `render`, `process`, `paramChanged`, `tail` or the note handlers on a kit class: they are the kit's.

## The blocks

All numbers are `f64`. Make a block only as a field (`osc: Osc = new Osc();`) or in a constructor; call it once a sample; give each signal its own.

- `Osc`: `sine(hz, fm = 0)`, `saw(hz)`, `square(hz)`, `pulse(hz, width)`, `triangle(hz)`. PolyBLEP and polyBLAMP: band-limited.
- `Noise`: `white()`, `pink()`, `random()`. Seeded: the same on every run.
- `Wavetable`: `harmonic(n, level)` in the constructor (n 1 to 32), `next(hz)`. Six band-limited copies, shared by equal tables.
- `Lfo`: `sine(hz)`, `triangle(hz)`, `saw(hz)`, `square(hz)`, `random(hz)`.
- `Adsr`: `set(attack, decay, sustain, release)`, `perc(attack, decay)`, `next()`, `done()`, `start()`, `release()`. The toolkit's envelope: a linear attack from where it is, exponential decay and release (the time is to -60 dB), idle at -80 dB.
- `Filter`: `lowpass(x, hz, resonance)`, `highpass`, `bandpass`, `notch`. A trapezoidal state-variable filter: stable at every setting and under modulation. `OnePole`: `lowpass(x, hz)`, `highpass(x, hz)`.
- `Smooth`: `next(target, seconds)`.
- `Delay(maxSeconds)`: `read(seconds)` then `write(x)`. Every delay line reads between samples by cubic Hermite interpolation; keep a swept delay 2 samples or more from 0 (under 2 its newest neighbour is guessed).
- `Echo(maxSeconds)`: `process(x, seconds, feedback, tone = 1)` returns the repeats alone. Feedback is held under 0.95 and under what would ring more than 40 s; the time glides.
- `PingPong(maxSeconds)`: `process(l, r, seconds, feedback)`, then `.l`, `.r`.
- `Reverb`: `process(l, r, seconds, damping)`, then `.l`, `.r`. Eight delay lines through a Householder reflection, two input diffusers.
- `Chorus`: `process(l, r, rateHz, depth)`; `Flanger`: `process(l, r, rateHz, depth, feedback)`; then `.l`, `.r`.
- `Compressor`: `gain(l, r, thresholdDb, ratio, attack = 0.01, release = 0.15, knee = 6, sidechainHz = 90)`: a gain to multiply both sides by. A quadratic soft knee `knee` dB wide (0 hard), attack and release the time to 63 % of a change in dB, linked stereo, a high-pass on what it listens to (0 off).
- `Limiter`: `gain(l, r, ceilingDb)`: a gain to multiply both sides by, no lookahead. Or `new Limiter(0.003)` (a lookahead in seconds, up to 0.01) and `process(l, r, ceilingDb)`, then `.l`, `.r`: the sound that much later, never past the ceiling, the gain coming down smoothly before a peak arrives; the kit reports the delay as latency. (Made with a lookahead, use `process`: the latency is reported either way.)
- `Drive`: `process(x, amount, bias = 0)`; `SoftClip`: `process(x)`. Anti-aliased (four times oversampled, first-order ADAA on tanh). Their filters delay the sound by about 3 samples at low frequencies: for a dry/wet mix, mix with `.dry` (the input through the same filters), never the raw input. `bias` -1 to 1 tilts the curve for even harmonics; its DC is taken away. One block per signal.
- `DcBlock`: `process(x, hz = 7)`: takes away 0 Hz.
- `Crusher`: `process(x, bits, rateHz)`.
- `Steps`: `next(stepsPerBeat, swing = 0)`: -1, or a step's place in its bar on the sample it starts. The toolkit's `StepClock`: counted from the host's bar start, a jump never fires what it skipped. An instrument's `pattern()` runs every sample and may call `this.play(key, velocity, seconds)`.
- Functions: `drive(x, amount)`, `softClip(x)` (sound1's, memoryless: they alias on bright loud input; prefer the blocks), `mix(dry, wet, amount)`, `panLeft(pan)`, `panRight(pan)`, `beats(n)`, `tempo()`, `beat()`, `playing()`, `sampleRate()`, and the EST library's `dbToGain`, `gainToDb`, `keyToHz`, `clamp`.

There is no sample player: the one-answer path carries text files only (no audio assets). A plugin with samples is made from the `sampler-as` template.

## The version is in the name

A plugin's source names the kit it was written for: `from "sound2"`. **sound2 never changes what a plugin built on it sounds like.** It may gain a block or a function; a fix that would move one sample of an existing render goes into a new kit beside it (`sdk/as/sound3`, added to `SOUND_KITS` in `server/studioTemplates.mjs`), and sound2 stays served for good, as sound1 does.

`sdk/tests/sound2.examples.test.ts` holds this: `frozen.json` is a hash of each example's render (sound1's examples on sound2, the sixteen-voice test, and sound2's own `test/rack`), and the test fails when one moves. `dsp/` holds the catalogue toolkit's files as they were when sound2 shipped.

## In a folder made by `est new`

Copy this folder beside the folder's `est/` (its `asconfig.json` already looks there): `import … from "sound2"` then resolves. A plugin with a long `Echo` needs `"maximumMemory": 64` in `asconfig.json` and `limits.memoryPagesMax: 64` in `est.json`.

## Tests

- `sdk/tests/sound2.test.ts`: what sound2 changes, measured against sound1 and the formulas (the probe `test/probe` holds both kits' blocks): Drive's and SoftClip's aliasing, the dry path lined up, a bias's DC removed, the cubic read's loss, the compressor's static curve within ±0.2 dB of the knee formula from -60 to +18 dBFS, the lookahead limiter never above its ceiling and as late as it reports, every block after a 0 dBFS impulse, at 44.1, 48 and 96 kHz.
- `sdk/tests/sound2.examples.test.ts`: sound1's examples built on sound2 by the one word, the whole validator, the output stage, block cuts of 1 to 113 frames rendering the same, the fuel, the freeze.

The approach to the saturation, the DC blocker, the delay interpolation and the dynamics follows "DSP for Vibecoders" (c) 2026 georgi, MIT licence (`sdk/docs/THIRD_PARTY.md`); the code is our own.
