// sound2: Cyber's sound kit for EST plugins in AssemblyScript, version 2. A plugin says what one
// voice sounds like (`Instrument`, `Voice`) or what happens to the input (`Effect`), one sample at a
// time, out of blocks; the kit supplies the rest. Read README.md.
//
// `import … from "sound2"` is all a plugin needs: the EST library's names it uses are here too. The
// name carries the version: sound2 never changes what a plugin built on it sounds like (a change that
// would is `sound3`, beside it), so source written for it builds the same later. Every name sound1
// exports is here with the same shape, so a plugin moves from sound1 by changing the one word.
//
// What sound2 changes from sound1 (docs/releases/1.1002.0.md): anti-aliased saturation (`Drive`,
// `SoftClip`: four times oversampled, first-order antiderivative anti-aliasing), a DC blocker
// (`DcBlock`), delay lines read by cubic Hermite interpolation, a compressor with a soft knee working in
// decibels and a sidechain high-pass, a limiter with true lookahead (its latency reported), and an
// output stage that leaves everything up to full scale untouched (`fullHeadroom()` to pass it all).

export { Adsr, Block, Descriptor, Effect, Instrument, Sound, VOICE_GAIN, Voice, barStart, beat, beats, choice, fullHeadroom, meterDen, meterNum, param, playing, prepareSound, sampleRate, start, tempo } from "./core";
export { Filter, Lfo, Noise, OnePole, Osc, Smooth, Wavetable } from "./blocks";
export { Chorus, Delay, Echo, Flanger, PingPong, Reverb } from "./fx";
export { Compressor, Crusher, Limiter, drive, mix, panLeft, panRight, softClip } from "./dyn";
export { DcBlock, Drive, SoftClip, adaaTanh, lnCosh, tanhExact } from "./sat";
export { Steps } from "./steps";
export { quiet, sinPhase, tanhFast } from "./fast";
// The EST library's own (a plugin on the kit imports from "sound2" alone).
export { Io, Note, Param, Plugin, alloc, clap_entry, free, isReady } from "est";
export { clamp, dbToGain, exp, exp2, floor, gainToDb, keyToHz, ln, log2, round, sinTurns, cosTurns } from "est";
