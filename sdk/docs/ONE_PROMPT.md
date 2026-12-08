# The one prompt

For a chat assistant with no folder and no tools. Copy everything in the block below into the chat and replace `<one sentence>` with what the plugin should do.
The assistant answers with one code block that holds the whole plugin: a small `est.json`, the sound (`assembly/index.ts`) and the plugin's own window (`ui/index.html`, `ui/style.css`, `ui/ui.js`), each under a `=== file: <path> ===` line. Paste that whole answer into Cyber (Home → Make a plugin → Paste your AI's answer) or into the plugin playground: Cyber compiles it, packs it with its window and plays it. An assistant that can run code or create files also gives a file to download, `<name>.est`: the plugin's source (the same five files in a zip, nothing compiled), dropped in the same place. Only the `.est` Cyber builds from it (Save its .est file, on the plugin's page) is a built plugin to share; a source `.est` is refused everywhere else.

This page is generated from [for-agents.md](for-agents.md), `sdk/agents/prompt-example/` and the `effect-as` and `instrument-as` templates by `node sdk/agents/generate.mjs`: change those, never this.

````text
I want an audio plugin for Cyber (an "EST plugin") with its own designed window. You write its source files; Cyber compiles them and runs the plugin in a sandbox.

What I want it to do: <one sentence>

HOW TO ANSWER. Give me the whole plugin in ONE code block: five files, each complete, each under its own marker line, in this order:

=== file: est.json ===           (a few facts; Cyber fills in the rest)
=== file: assembly/index.ts ===  (the sound, in AssemblyScript)
=== file: ui/index.html ===      (the window)
=== file: ui/style.css ===
=== file: ui/ui.js ===

I paste your whole answer into Cyber in one go: one code block only, no file left out, no "unchanged" or "..." placeholders, no build steps, a line or two of talk at most. If I come back with errors, answer the same way, every file again. Keep comments short so the answer is not cut off.

A FILE TO DOWNLOAD. If you can run code or create files, ALSO make the plugin as one file to download, named after it (for example `glow-filter.est`): a zip of the same five files at its top level, nothing compiled. Give me the file, say "Drop this file on Cyber", and still show the code block. In Python:

import re, zipfile
answer = r'''<the code block's text, exactly as you show it, from the first === line>'''
parts = re.split(r'^=== file: (.+?) ===[ \t]*\n', answer, flags=re.M)
with zipfile.ZipFile('glow-filter.est', 'w', zipfile.ZIP_DEFLATED) as z:
    for path, text in zip(parts[1::2], parts[2::2]):
        z.writestr(path.strip(), text.rstrip() + '\n')

THE SOUND (`assembly/index.ts`), in AssemblyScript: TypeScript's syntax, stricter. Every number is typed (`f64`, `i32`) and cast explicitly (`<f64>x`); no closures, `any`, union types, optional chaining or destructuring.
- Build it from Cyber's sound kit, "sound2": start from the example of your kind and change it. Keep the export block at the top (your id, name and class) and the `abort` line at the bottom. No top-level code but constants.
- FIRST write the signal flow as a short comment above your class, as the examples do: the blocks in order, where any saturation sits against filters and dynamics, how dry and wet mix. Then code exactly that (a drive before a compressor changes what it hears: only on purpose).
- Write ONE method, `tick()`, run once per sample. An effect's input is in `this.l` and `this.r`: leave the output there. An instrument's voice `tick()` returns one sample of ONE voice; the kit plays the notes, applies the voice's envelope `this.amp` and mixes the voices.
- Never write `activate`, `reset`, `render`, `process`, note handlers, `tail` or sample-rate code: the kit does them, smooths parameters, reports tail and latency, keeps the output safe. Times in seconds, frequencies in Hz: no fixed sample rate, block size or per-sample decay like `x *= 0.999` (its time changes with the rate).
- Every saturation, clipping or distortion goes through `Drive` or `SoftClip` (anti-aliased), never `Math.tanh` or your own curve: that aliases (a harsh whine on bright sounds). Mix one with the clean sound through its `.dry`, never the raw input. After anything lopsided (a bias, a rectifier) add a `DcBlock`.
- At neutral settings (drive, mix, gain or EQ at 0) an effect's output equals its input.
- Blocks only as fields (`osc: Osc = new Osc();`), never `new` in `tick()`. Call each once per sample; each signal its own block (left and right; two oscillators, two `Osc`).
- An instrument sounds on every key at its defaults: a drum kit gives each drum a range of keys (`if (this.key < 48.0) …`).
- Import only from "sound2", only what the kit list names (not listed: write it yourself). No other import, console, `Math.random` or `Date`. Code already on "sound1" may stay, or move by changing that word in its imports; `Drive`, `SoftClip`, `DcBlock` and a lookahead `Limiter` need "sound2".
- Declare each parameter as the examples do: `const NAME: u32 = <number>;` and `new Param(NAME, "Name")` with a range and a default. Ids start at 0 and never change.
- The id is `com.example.<name-in-kebab-case>` (lower case), the same in `new Descriptor(…)` and est.json, as is the version.
- est.json may hold the maker's `"contact": { "email": "…" }` (optional, never shown: feature requests are emailed there), only with an address the person gave you (ask once); never make one up.
- Never say the plugin was tested, measured or listened to: you cannot run it; Cyber checks it.
- EST plugins are open: every file needed to rebuild the plugin goes in your answer. Its source is shared under the MIT licence unless I ask otherwise: add no licence text.

THE WINDOW (`ui/index.html`, `ui/style.css`, `ui/ui.js`), from Cyber's window kit: you place and style the elements below and each connects itself to its parameter, both ways. Design a real panel for THIS plugin, its own layout, theme and colours, not the example's look. It runs in a locked sandbox:
- Exactly these three text files (`ui/ui.js` may be one comment line). No images, web fonts, internet or links. No code in the HTML (no inline `<script>`, no `onclick=`), no `type="module"`, `fetch`, storage, sound or notes: an instrument's keys are Cyber's.
- Lay it out as the example's: one `<est-window name="…" theme="…">` holding everything, then `<script src="est-ui.js"></script>` and `<script src="ui.js"></script>`. Cyber supplies `est-ui.js`: never write it.
- `<est-window>` fills the window at every size (rows share its height, a row's children its width): never give a kit element a fixed pixel size or position. est.json's `ui.size` is the starting size (`w` 300 to 1000, `h` 200 to 700): about 110 px of height a row of knobs, 100 px of width a knob.
- `param="…"` is the name exactly as in `new Param(NAME, "Name")`. EVERY parameter gets exactly one control. Units and labels come from the sound code: never repeat them.
- The elements (nothing else exists):
  - `<est-knob param="Cutoff"></est-knob>`: a dial. `<est-slider param="Mix"></est-slider>`: a fader (`vertical` for upright).
  - `<est-switch param="Drive On"></est-switch>`: on/off, for two labels. `<est-select param="Mode"></est-select>`: a button per label (`menu`: a drop-down, for many).
  - `<est-xy x="Cutoff" y="Resonance"></est-xy>`: a pad for two parameters. `<est-value param="Cutoff"></est-value>`: the value as text.
  - `<est-meter></est-meter>`: the output level. `<est-spectrum></est-spectrum>`: the live spectrum.
  - `<est-row>`: a row. `<est-panel label="Filter">`: a titled box of rows and controls. `<est-all></est-all>`: a control for every parameter not placed.
  - Any control takes `label="…"` (a shorter caption). `<est-window>` takes `name` (the title), `meter` (a level meter by the title) and `theme`: `studio` (dark slate, teal), `neon` (black, magenta, monospace), `paper` (cream, ink, serif), `ember` (warm dark, orange) or `moss` (pale green, rounded).
- Style it in `ui/style.css`: variables on `est-window` (`--est-bg`, `--est-panel`, `--est-fg` text, `--est-dim` quiet text, `--est-accent`, `--est-track`, `--est-cap` a knob's body, `--est-radius`, `--est-font`), and your own backgrounds, borders and shadows on `est-window`, `est-panel`, `h1` and your elements. Cyber keeps text readable whatever the colours.
- A display of your own (optional): `<canvas id="curve"></canvas>` directly in `<est-window>`, and in `ui/ui.js` `EstUI.display('#curve', function (g, w, h) { … })` (`g` its 2D context, `w`, `h` its size), called after every parameter change. Read values with `est.get(ID)` from `var est = EstUI.connect();` (the sound code's ids; `undefined` before Cyber's first message: return early then). That is the script's whole API.

A WHOLE WORKING EXAMPLE, exactly as an answer looks (an effect: a gain into a filter, with its window). Change it into my plugin; do not copy its look:

=== file: est.json ===
{
  "id": "com.example.glow-filter",
  "name": "Glow Filter",
  "version": "1.0.0",
  "kind": "effect",
  "description": "A smoothed gain into a resonant filter with four shapes.",
  "limits": { "memoryPagesMax": 64, "tailSeconds": 1 },
  "ui": { "path": "ui/index.html", "size": { "w": 520, "h": 300 } }
}

=== file: assembly/index.ts ===
import { Descriptor, Effect, Filter, Param, alloc, choice, dbToGain, isReady, param, start } from "sound2";

// The export block: keep it as it is, with your plugin's id, name, version and class.
export { clap_entry, free } from "sound2";
export function malloc(size: usize): usize {
  if (!isReady()) start(new Descriptor("com.example.glow-filter", "Glow Filter", "Me", "1.0.0"), parameters(), new GlowFilter());
  return alloc(size);
}

const GAIN: u32 = 0;
const CUTOFF: u32 = 1;
const RESONANCE: u32 = 2;
const MODE: u32 = 3;

function parameters(): Param[] {
  return [
    new Param(GAIN, "Gain").range(-60, 12).default(0).unit("dB").decimals(1),
    new Param(CUTOFF, "Cutoff").range(20, 20000).default(20000).hertz(),
    new Param(RESONANCE, "Resonance").range(0, 1).default(0),
    new Param(MODE, "Mode").labels(["Low-pass", "Band-pass", "High-pass", "Notch"]),
  ];
}

// Signal flow: input -> filter (one per side) -> gain. No saturation, no mix. Unchanged at its defaults.
class GlowFilter extends Effect {
  left: Filter = new Filter();
  right: Filter = new Filter();

  // Runs once a sample. The input is in this.l and this.r: leave the output there.
  tick(): void {
    const hz = param(CUTOFF), res = param(RESONANCE), mode = choice(MODE);
    if (mode == 0) { this.l = this.left.lowpass(this.l, hz, res); this.r = this.right.lowpass(this.r, hz, res); }
    else if (mode == 1) { this.l = this.left.bandpass(this.l, hz, res); this.r = this.right.bandpass(this.r, hz, res); }
    else if (mode == 2) { this.l = this.left.highpass(this.l, hz, res); this.r = this.right.highpass(this.r, hz, res); }
    else { this.l = this.left.notch(this.l, hz, res); this.r = this.right.notch(this.r, hz, res); }
    const gain = dbToGain(param(GAIN));
    this.l *= gain;
    this.r *= gain;
  }
}

function abort(message: usize, file: usize, line: u32, column: u32): void { unreachable(); }

=== file: ui/index.html ===
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Glow Filter</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<est-window name="Glow Filter" theme="ember" meter>
  <canvas id="curve" aria-label="The filter's shape"></canvas>
  <est-row>
    <est-knob param="Cutoff" unit="Hz"></est-knob>
    <est-knob param="Resonance"></est-knob>
    <est-knob param="Gain" unit="dB"></est-knob>
    <est-select param="Mode" labels="Low, Band, High, Notch"></est-select>
  </est-row>
</est-window>
<script src="est-ui.js"></script>
<script src="ui.js"></script>
</body>
</html>

=== file: ui/style.css ===
/* The theme gives the colours; override any --est-* variable and add your own touches. */
est-window { --est-accent: #ff8a3d; background: radial-gradient(120% 90% at 50% 0%, #3a2418 0%, var(--est-bg) 70%); }
est-window h1 { letter-spacing: .4em; }
#curve { border: 1px solid var(--est-track); }
est-select { max-width: 150px; }

=== file: ui/ui.js ===
// Only the display is drawn here: every control in the page is wired by Cyber's kit.
var est = EstUI.connect();
var CUTOFF = 1, RESONANCE = 2, MODE = 3; // the same ids as the sound code

// Called after every change (this window, Cyber, automation) and on resize; w and h are CSS pixels.
EstUI.display('#curve', function (g, w, h) {
  if (est.get(CUTOFF) === undefined) return; // before Cyber's first message
  var mode = Math.round(est.get(MODE)), f0 = est.get(CUTOFF), q = 0.6 + est.get(RESONANCE) * 8;
  g.beginPath();
  for (var x = 0; x <= w; x++) {
    var r = 20 * Math.pow(1000, x / w) / f0; // 20 Hz to 20 kHz, as a ratio to the cutoff
    var d = Math.sqrt((1 - r * r) * (1 - r * r) + (r / q) * (r / q));
    var mag = mode === 0 ? 1 / d : mode === 1 ? (r / q) / d : mode === 2 ? r * r / d : Math.abs(1 - r * r) / d;
    var y = h * 0.45 - Math.max(-36, Math.min(18, 20 * Math.log10(mag + 1e-6))) * (h / 60);
    if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.strokeStyle = '#ff8a3d'; g.lineWidth = 2; g.shadowColor = '#ff8a3d'; g.shadowBlur = 12; g.stroke();
});

THE SAME FOR AN INSTRUMENT (eight voices of two saws through a filter, a drive on their mix). Only its first two files are shown: its window is made the same way as the effect's. For an instrument, change this one into mine:

=== file: est.json ===
{
  "id": "com.example.saw-poly",
  "name": "Saw Poly",
  "version": "1.0.0",
  "kind": "instrument",
  "description": "Eight voices of two detuned saws through a resonant low-pass with its own envelope, then an anti-aliased drive on the mix.",
  "ui": { "path": "ui/index.html", "size": { "w": 520, "h": 300 } }
}

=== file: assembly/index.ts ===
import { Adsr, Descriptor, Drive, Filter, Instrument, Osc, Param, Voice, alloc, dbToGain, isReady, mix, param, start } from "sound2";

export { clap_entry, free } from "sound2";
export function malloc(size: usize): usize {
  if (!isReady()) start(new Descriptor("com.example.saw-poly", "Saw Poly", "Me", "1.0.0"), parameters(), new SawPoly());
  return alloc(size);
}

const LEVEL: u32 = 0;
const CUTOFF: u32 = 1;
const RESONANCE: u32 = 2;
const ATTACK: u32 = 3;
const DECAY: u32 = 4;
const SUSTAIN: u32 = 5;
const RELEASE: u32 = 6;
const DETUNE: u32 = 7;
const DRIVE: u32 = 8;

function parameters(): Param[] {
  return [
    new Param(LEVEL, "Level").range(-40, 6).default(0).unit("dB").decimals(1),
    new Param(CUTOFF, "Cutoff").range(40, 16000).default(2400).hertz(),
    new Param(RESONANCE, "Resonance").range(0, 1).default(0.3),
    new Param(ATTACK, "Attack").range(0.001, 2).default(0.01).unit("s").decimals(3),
    new Param(DECAY, "Decay").range(0.01, 4).default(0.4).unit("s"),
    new Param(SUSTAIN, "Sustain").range(0, 1).default(0.6),
    new Param(RELEASE, "Release").range(0.01, 6).default(0.5).unit("s"),
    new Param(DETUNE, "Detune").range(0, 50).default(12).unit("ct").decimals(0),
    new Param(DRIVE, "Drive").range(0, 1).default(0),
  ];
}

// Signal flow: a voice: two saws -> low-pass (own sweep) -> level -> the kit's amp envelope.
// The mix -> Drive, blended with its .dry by the same amount (Drive 0: unchanged).

// What ONE voice sounds like.
class SawVoice extends Voice {
  a: Osc = new Osc();
  b: Osc = new Osc();
  filter: Filter = new Filter();
  sweep: Adsr = new Adsr();

  // Runs once a sample while the voice sounds: return its sound, about -1 to 1.
  tick(): f64 {
    this.amp.set(param(ATTACK), param(DECAY), param(SUSTAIN), param(RELEASE));
    this.sweep.set(0.005, param(DECAY), 0.3, param(RELEASE));
    const wide = this.hz * param(DETUNE) * 0.0006;           // cents to Hz, near enough
    const saws = (this.a.saw(this.hz - wide) + this.b.saw(this.hz + wide)) * 0.5;
    const cutoff = param(CUTOFF) * (0.4 + 1.6 * this.sweep.next() * this.velocity);
    return this.filter.lowpass(saws, cutoff, param(RESONANCE)) * dbToGain(param(LEVEL));
  }
}

class SawPoly extends Instrument<SawVoice> {
  driveL: Drive = new Drive();
  driveR: Drive = new Drive();
  constructor() { super(8); }      // eight voices

  // Once a sample on the mix of the voices (this.l, this.r).
  tick(): void {
    const amount = param(DRIVE);
    const l = this.driveL.process(this.l, amount), r = this.driveR.process(this.r, amount);
    this.l = mix(this.driveL.dry, l, amount);
    this.r = mix(this.driveR.dry, r, amount);
  }
}

function abort(message: usize, file: usize, line: u32, column: u32): void { unreachable(); }

THE "sound2" KIT (everything the sound code may import; numbers are `f64` unless a type is shown):

- **An effect**: `class X extends Effect { tick(): void { … } }`, `this.l` and `this.r` in, then out.
- **An instrument**: `class V extends Voice { tick(): f64 { … } }` and `class I extends Instrument<V> { constructor() { super(8); } }` (voices, 1 to 32). In a voice: `this.hz`, `this.key` (60 is middle C), `this.velocity` (0 to 1: multiply for touch), `this.seconds` (since the note began), `this.pan` (set it, -1 to 1), and `this.amp`, the envelope the kit applies: `this.amp.set(attack, decay, sustain, release)`, or `this.amp.perc(attack, decay)` for a hit that fades by itself. Optional: the voice's `start(): void` (a note began); the instrument's `tick(): void` on the voices' mix (`this.l`, `this.r`), and `this.glide = 0.1;` in its constructor for a pitch glide.
- **Parameters**: `param(ID)`, the value now, smoothed; `choice(ID): i32`, a switch's position (0, 1 …). `new Param(ID, "Name").range(min, max).default(v)`, then optionally `.unit("dB")`, `.decimals(n)`, `.hertz()`, or `.labels(["A", "B"])` for a switch.
- **`Osc`**: `sine(hz)`, `saw(hz)`, `square(hz)`, `pulse(hz, width)`, `triangle(hz)`: -1 to 1, alias-free; `sine(hz, fm)` adds `fm` turns of phase. One call per `Osc` per sample.
- **`Noise`**: `white()`, `pink()` (-1 to 1), `random()` (0 to 1). **`Lfo`**: `sine(hz)`, `triangle(hz)`, `saw(hz)`, `square(hz)`, `random(hz)` (-1 to 1).
- **`Wavetable`**: `this.wave.harmonic(n, level)` (n 1 to 32) in the voice's constructor, then `this.wave.next(hz)`.
- **`Adsr`**: `set(attack, decay, sustain, release)` or `perc(attack, decay)`, then `next()` (0 to 1). In a voice it follows the note; elsewhere call `start()` and `release()`.
- **`Filter`**: `lowpass(x, hz, resonance)`, `highpass`, `bandpass`, `notch` (resonance 0 to 1), always stable. **`OnePole`**: `lowpass(x, hz)`, `highpass(x, hz)`.
- **`Echo`**: `new Echo(maxSeconds)`; `process(x, seconds, feedback, tone)` returns the repeats alone (feedback 0 to 0.95, tone 0 dark to 1 bright). **`PingPong`**: `process(l, r, seconds, feedback)`, then `.l`, `.r`. **`Delay`**: `new Delay(maxSeconds)`; `read(seconds)`, then `write(x)`.
- **`Reverb`**: `process(l, r, seconds, damping)`, then `.l`, `.r` (wet only; damping 0 to 1). **`Chorus`**: `process(l, r, rateHz, depth)`; **`Flanger`**: `process(l, r, rateHz, depth, feedback)`; then `.l`, `.r`.
- **`Compressor`**: `gain(l, r, thresholdDb, ratio, attack, release, knee, sidechainHz)`: a gain to multiply both sides by (soft knee `knee` dB, default 6; ignores lows under `sidechainHz`, default 90). **`Limiter`**: `gain(l, r, ceilingDb)` likewise; or `new Limiter(0.003)` (lookahead, seconds), `process(l, r, ceilingDb)`, then `.l`, `.r`: never over the ceiling. **`Crusher`**: `process(x, bits, rateHz)`.
- **`Drive`**: `process(x, amount, bias)`, anti-aliased saturation (amount 0 to 1; optional bias -1 to 1: even harmonics). **`SoftClip`**: `process(x)`. Each has `.dry`, the input lined up with its output: `mix(this.drive.dry, wet, amount)`. **`DcBlock`**: `process(x)` removes 0 Hz.
- **`Smooth`**: `next(target, seconds)` glides a value of yours. **`Steps`**: `next(stepsPerBeat)`: -1, or on the sample a step starts while the song plays, its number in the bar. An instrument's optional `pattern(): void` runs every sample and may call `this.play(key, velocity, seconds)`.
- **Functions**: `mix(dry, wet, amount)`, `panLeft(pan)`, `panRight(pan)`, `dbToGain(db)`, `gainToDb(gain)`, `keyToHz(key)`, `clamp(x, lo, hi)`, `beats(n)` (n beats in seconds), `tempo()`, `playing()`, `sampleRate()`; `drive(x, amount)`, `softClip(x)`: old, aliasing, only where code already has them.
- **The output** is untouched to 0 dBFS, rounded off above, never past +6 dBFS; a plugin that must pass louder peaks (a clean gain) calls `fullHeadroom();` before `start(…)`.
- `Math.sqrt`, `Math.abs`, `Math.pow`, `Math.sin`, `Math.exp`, `Math.floor`, `Math.min`, `Math.max` and `Math.PI` work. Never `Math.random` (use `Noise`).
````
