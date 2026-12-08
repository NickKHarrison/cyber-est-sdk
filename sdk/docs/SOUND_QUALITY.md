# Sound that holds up

A plugin can build, pass every check and still sound wrong: a whine on bright sounds, a click when a knob moves, a thump when it is switched on, a filter that is an octave off at 96 kHz. This page is for anyone writing an EST plugin, and for the AI assistant writing it for them: the usual ways a plugin's sound goes wrong, what Cyber's sound kit `sound2` already does about each, what is still yours, and what Cyber's checks measure.

It is adapted, in our own words, from the book "DSP for Vibecoders" (copyright (c) 2026 georgi, MIT licence; [the notice](THIRD_PARTY.md)). The book is written for C++ plugins in a desktop host; everything here is about EST plugins in Cyber.

## Write the signal flow first

Most of what goes wrong is decided before any maths: the order of the blocks. Reverb then distortion and distortion then reverb are two different effects; a clipper in front of a compressor flattens the peaks before the compressor can measure them, so its ratio no longer means anything.

So before the code, write down, in a few lines (a comment at the top of the sound code is enough):

- the blocks in order, left to right;
- where any saturation or clipping sits relative to filters and dynamics, and why;
- how much level each stage expects (does anything before it make the sound louder?);
- whether anything delays the sound (oversampling filters, a lookahead), and by how much;
- how dry and wet are mixed (a straight crossfade, or the wet added on top), and that the dry is lined up with the wet.

Then write the code to match it, block for block, and check the code against it after every change. Cyber's make-a-plugin prompt asks an assistant for exactly this comment, and its examples have one.

## The ways it goes wrong

### Aliasing: a whine on bright sounds

Anything that bends the waveform (saturation, clipping, distortion, a wavefolder, even `Math.tanh` on the sample) makes new harmonics above the input. In a digital signal, every harmonic above half the sample rate folds back down into the audible range at a frequency that has nothing to do with the note: a 10 kHz cymbal partial through a plain tanh at 44.1 kHz puts energy at 14.1, 5.9 and 18.2 kHz. That is the brittle, harsh sound of cheap distortion.

The same happens with an oscillator written as `2 * phase - 1`: a sawtooth's harmonics run on for ever, and the high ones fold back.

**What sound2 does:** `Drive` and `SoftClip` run the curve four times oversampled with first-order antiderivative anti-aliasing (ADAA): a 15 kHz tone at -1 dBFS leaves alias spurs at -51 to -104 dBFS, where a plain curve leaves them at -8 to -28 ([sound2's README](../as/sound2/README.md)). `Osc` is band-limited (PolyBLEP), and `Wavetable` keeps only the harmonics under half the rate.

**What is yours:** put every saturation through `Drive` or `SoftClip`, one block per signal, and every oscillator through `Osc` or `Wavetable`. The free functions `drive()` and `softClip()` are the first kit's memoryless curves and alias; they stay only for code that already uses them. A curve of your own (a wavefolder, a rectifier) on the raw sample aliases too: if you need one, run it at a higher rate or keep it gentle, and listen on a high note.

### Clicks and zipper noise

A value that jumps from one sample to the next is a click; a knob that moves in steps is a buzzing "zipper". It happens when a level or a cutoff is set straight from a parameter, when a note is cut off, when a delay's read point jumps, or when a switch flips between two signals.

**What sound2 does:** `param(ID)` is already glided over 8 ms; every voice ends through its envelope `this.amp`, and a stolen voice fades over 3 ms; delay lines read between samples (cubic Hermite) and the `Echo` time glides; the output fades out over 5 ms before the plugin sleeps.

**What is yours:** glide your own values too (`Smooth`), above all anything computed from a parameter in a way that jumps (a choice that changes a level, a tempo-synced time). A switch between two sounds is a crossfade over 5 to 10 ms, never an `if`. A modulated delay keeps at least 2 samples between its read point and 0: centre the wobble around a fixed base delay instead of letting it touch zero, and never skip or repeat samples to stay in range.

### DC offset: the thump

A curve that is not the same on both sides (a tube-like bias, a rectifier, an asymmetric clip) adds even harmonics, which is often the point, and also a constant offset, 0 Hz. It wastes headroom, makes the next compressor or saturator behave differently on each side, and thumps when the plugin is switched in or out.

**What sound2 does:** `Drive`'s `bias` tilts the curve and takes its own DC away. `DcBlock` (a one-pole high-pass at 7 Hz whose coefficient is worked out from the sample rate) does the same for anything else.

**What is yours:** a `DcBlock` after every lopsided stage of your own.

### Latency and comb filtering

Some processing delays the sound: oversampling filters by a few samples, a lookahead limiter by its lookahead. Mixed with a dry signal that was not delayed the same, the two cancel at some frequencies and add at others: a comb filter, hollow and phasey. And a delay the host is not told about puts the track out of time with the others.

**What sound2 does:** `Drive.dry` and `SoftClip.dry` are the input through exactly the same filters, so `mix(this.drive.dry, wet, amount)` never combs. `new Limiter(0.003)` with `process()` delays the sound by its lookahead and the kit reports that as the plugin's latency, so Cyber lines the track up.

**What is yours:** mix with `.dry`, never the raw input, whenever the wet went through a `Drive` or a `SoftClip`. A lookahead limiter of your own, or any other delay you add on purpose, must be reported (the kit does it for its own blocks only).

### Block-size dependence

The host hands a plugin its audio in blocks, and an event (a note, a knob change) cuts a block into pieces. A plugin whose sound depends on where the blocks start (state reset per block, a smoother stepped once a block, a counter that restarts) sounds different every time it plays.

**What sound2 does:** you write one `tick()` a sample; the kit runs the block loop and carries every block's state across every cut. Its tests render its own example cut into 1, 3, 7, 13, 37 and 113 frames and get the same samples bit for bit.

**What is yours:** keep all state in fields, never in something worked out once a block, and read the song's position from the kit (`beat()`, `Steps`), never from a count of blocks.

### Sample-rate dependence

Cyber runs at 44.1, 48 or 96 kHz. A plugin that counts in samples (a decay of `x *= 0.999` each sample, a delay of 4800 samples, a filter coefficient worked out for 48 kHz) sounds different at each rate: the decay is shorter at 96 kHz, the filter an octave off.

**What sound2 does:** every block takes seconds and Hz and works out its own coefficients from the rate; buffers are sized for 96 kHz.

**What is yours:** times in seconds, frequencies in Hz, always. If you must have a per-sample constant, compute it from `sampleRate()` (a one-pole step for a time of `t` seconds is `exp(-1 / (t * sampleRate()))`), never write the number.

### Denormal numbers

A feedback path or a filter's memory, left to die away in silence, ends in subnormal numbers, so small that the processor handles them many times more slowly. Nothing is heard, but a silent plugin can use the whole audio budget.

**What sound2 does:** every state that feeds itself is set to 0 below 1e-20, and after its reported tail the plugin sleeps.

**What is yours:** the same for any feedback you build yourself from `Delay`, and its ring time added with `ring()`.

### Gain staging and the order of blocks

Inside a plugin, numbers have plenty of room: nothing needs to clip at 0 dBFS until the very end. A plugin that limits its own output at some arbitrary level, or that is louder or quieter at its neutral settings, is wrong, however good its reasons sound.

**What sound2 does:** the output is untouched up to 0 dBFS and rounded off smoothly above, never past +6 dBFS. `fullHeadroom()` passes louder peaks untouched for a plugin that must (a clean gain or utility; Cyber's own limit at ±4 still applies).

**What is yours:**

- **Unity at neutral.** With drive, mix, gain or EQ at their neutral settings, an effect's output equals its input: the same level, no colour, no delay you did not report. A `Drive` at amount 0 still has a curve (about +2.4 dB on quiet sounds): blend it in with the same amount (`mix(this.drive.dry, wet, amount)`) so that 0 really is clean.
- **Level-preserving curves.** `Drive`'s curve is normalised so a full-scale input stays near full scale, rather than a curve that gets 18 dB quieter as the drive goes up.
- **Order on purpose.** Saturation before a compressor changes what the compressor hears; after it, it colours what the compressor let through. Choose, and write it in the signal flow.

### Dynamics

A compressor measures a level, works out how much to turn down, and turns down. Each step has a way to go wrong: a hard knee crackles on notes that sit at the threshold; a gain smoothed as a plain level pumps unevenly; each side compressed alone shifts the stereo image on every hit; a kick drum in the detector pumps the whole mix.

**What sound2 does:** `Compressor.gain` takes the louder side (both sides get the same gain), moves the gain in dB with attack and release as the time to 63 % of a change, has a quadratic soft knee (6 dB wide unless you say otherwise) and a high-pass on what it listens to (90 Hz unless you say otherwise). `Limiter` with a lookahead turns down before a peak arrives and never passes its ceiling.

**What is yours:** choose the knee, the sidechain high-pass and the ballistics for what the plugin is for, and put a lookahead `Limiter` last when the plugin must never pass a ceiling.

## What Cyber's checks measure

Every plugin added to Cyber goes through the same checks as `npx est validate` (rule ids in [validator-rules.md](validator-rules.md)):

- **The behaviour checks** (EST-C024 to EST-C030) must pass: every note ends, nothing sticks in the subnormal range in silence (EST-C027), nothing sounds past the reported tail (EST-C028), a render from a bar matches playing through it (EST-C029), a transport jump fires no skipped steps (EST-C030).
- **The add-time checks** (EST-C031 to EST-C040, EST-U006) are warnings, run in a few seconds after a plugin of your own is added: no sound or nothing changes (EST-C031), a note or a tail that never dies away (EST-C032), dangerously loud at its defaults (EST-C033), a DC offset (EST-C034), output that is not a number or that the host has to limit (EST-C035), a click when a note ends (EST-C036), too heavy to run (EST-C037), a control that does nothing (EST-C038), controls that together break the sound (EST-C039), pitch or time that follows the sample rate (EST-C040), a window naming a parameter the plugin lacks (EST-U006).
- **Further sound-quality checks** (aliasing, clicks when a knob moves, and the like) are added under their own rule ids as they are written: the rule list is always the current one.

A check measures one thing on one test signal. Passing all of them does not make a plugin sound good, and a plugin written to pass a check rather than to sound right will find a way to pass it (the book calls this Goodhart's law: when a measure becomes a target, it stops measuring). Treat a failure as a fault in the sound to fix at its root, never as a test to argue with.

## Listen, and say what you did not do

Numbers check the contract; ears check the music. When you listen:

- **Match the levels first.** Of two versions, the louder one sounds better, even when it is worse. Compare at the same loudness.
- **Listen on more than one sound:** sparse drums, a dense mix, a voice, a bass, a quiet fade. A plugin that shines on one loop can fail on the next.
- **Listen in the mix, and quietly**, not only solo and loud.
- **Sort what you hear:** meant (it is in the signal flow), an accepted trade-off (say so), or a fault (fix it).

And say plainly what was not done. An assistant that writes a plugin cannot hear it and usually cannot run it: it must never say the plugin was tested, measured or listened to. "Built, not yet heard" is an honest answer; "tested and sounds great" from something that never ran it is not.

## A short checklist

1. The signal flow is written down, and the code matches it.
2. Every saturation goes through `Drive` or `SoftClip`; every oscillator through `Osc` or `Wavetable`.
3. A dry/wet mix uses `.dry` where the wet went through a `Drive` or `SoftClip`.
4. A `DcBlock` follows every lopsided stage of your own.
5. Every time is in seconds, every frequency in Hz; no sample rate or block size is written in the code.
6. Every value of your own that moves is glided; every switch between sounds is a crossfade.
7. At neutral settings the output equals the input.
8. Any delay you add on purpose is reported.
9. `npx est validate` passes, and its warnings are read.
10. It has been listened to, level-matched, on more than one sound, or it says that it has not.
