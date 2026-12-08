/**
 * 1.1007: **the measurements behind the add-time checks' signal tests** (addChecks.ts' `clean`, `blocks` and
 * `level` checks, EST-C041 to EST-C045): a windowed amplitude spectrum, the alias frequencies of a tone, a
 * high-passed slew, a stepped tone and the levels read back from it. Pure arithmetic on arrays (no Web
 * Audio, no DOM), so each is tested alone (signalMeasures.test.ts) and the checks only decide.
 *
 * The tests themselves follow the "hard-to-game" measurements of the book "DSP for Vibecoders" (chapter 11
 * and appendix A.2; copyright (c) 2026 georgi, MIT licence: sdk/docs/THIRD_PARTY.md). The formulas are the
 * textbook ones (a Blackman–Harris window, a radix-2 FFT, an RBJ high-pass); the code is Cyber's own.
 */

/** The 4-term Blackman–Harris window of length `n` (side lobes about −92 dB, main lobe ±4 bins). */
export function blackmanHarris(n: number): Float64Array {
  const w = new Float64Array(n);
  const a0 = 0.35875, a1 = 0.48829, a2 = 0.14128, a3 = 0.01168;
  for (let i = 0; i < n; i++) {
    const x = (2 * Math.PI * i) / (n - 1);
    w[i] = a0 - a1 * Math.cos(x) + a2 * Math.cos(2 * x) - a3 * Math.cos(3 * x);
  }
  return w;
}

/** An in-place radix-2 FFT (`re`, `im` of a power-of-two length). */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]!; re[i] = re[j]!; re[j] = t; t = im[i]!; im[i] = im[j]!; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci, xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi;
        re[a] = re[a]! + xr; im[a] = im[a]! + xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/**
 * The amplitude spectrum of `n` samples of `x` from `from` (n a power of two), Blackman–Harris windowed and
 * scaled so a sine of amplitude A centred on a bin reads A: bin k is k × sr / n Hz, up to n / 2.
 */
export function amplitudeSpectrum(x: Float32Array, from: number, n: number): Float64Array {
  const w = blackmanHarris(n);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += w[i]!;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[from + i] ?? 0) * w[i]!;
  fft(re, im);
  const out = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) out[k] = (2 * Math.hypot(re[k]!, im[k]!)) / sum;
  return out;
}

/** The largest amplitude within `spread` bins of frequency `hz` (the window's main lobe). */
export function peakNear(spec: Float64Array, hz: number, sr: number, n: number, spread = 3): number {
  const k = Math.round((hz * n) / sr);
  let m = 0;
  for (let j = Math.max(0, k - spread); j <= Math.min(spec.length - 1, k + spread); j++) if (spec[j]! > m) m = spec[j]!;
  return m;
}

/** Where harmonic `k` of `f0` lands once folded below Nyquist (Hz). */
export function folded(k: number, f0: number, sr: number): number {
  const f = (k * f0) % sr;
  return f > sr / 2 ? sr - f : f;
}

/**
 * The single-tone aliasing test's frequencies: for a tone `f0` above sr / 4 every harmonic from the second
 * is past Nyquist, so whatever stands below Nyquist at a harmonic's folded frequency (other than `f0` and
 * DC) is aliasing. The harmonics 2…`orders`, each once, without the folds that land on `f0`, 0 or Nyquist.
 */
export function aliasFrequencies(f0: number, sr: number, orders = 16): number[] {
  const out: number[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  for (let k = 2; k <= orders; k++) {
    const f = folded(k, f0, sr);
    if (near(f, f0) || f < 1 || near(f, sr / 2) || out.some(x => near(x, f))) continue;
    out.push(f);
  }
  return out;
}

/** A biquad's coefficients (RBJ's high-pass), normalised by a0. */
function highPassCoefs(hz: number, q: number, sr: number) {
  const w = (2 * Math.PI * hz) / sr, cw = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0, b2: (1 + cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}

/** A 4th-order Butterworth high-pass at `hz` (two biquads, Q 0.5412 and 1.3066) of `x`, in doubles. */
export function highPass4(x: Float32Array, hz: number, sr: number, frames = x.length): Float64Array {
  let y = Float64Array.from(x.subarray(0, frames));
  for (const q of [0.5411961, 1.3065630]) {
    const c = highPassCoefs(hz, q, sr);
    const out = new Float64Array(frames);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < frames; i++) {
      const v = y[i]!;
      const o = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = o;
      out[i] = o;
    }
    y = out;
  }
  return y;
}

/** The largest first difference |y[n] − y[n−1]| of `y` over [from, to). */
export function maxSlew(y: Float64Array, from: number, to: number): { slew: number; at: number } {
  let m = 0, at = -1;
  for (let i = Math.max(1, from); i < Math.min(to, y.length); i++) {
    const d = Math.abs(y[i]! - y[i - 1]!);
    if (d > m) { m = d; at = i; }
  }
  return { slew: m, at };
}

/** A sine of amplitude `amp` at `hz`, `frames` long, the same on both channels. */
export function sine(hz: number, amp: number, frames: number, sr: number): [Float32Array, Float32Array] {
  const l = new Float32Array(frames);
  for (let i = 0; i < frames; i++) l[i] = amp * Math.sin((2 * Math.PI * hz * i) / sr);
  return [l, l.slice()];
}

/** The level steps of the transfer-curve sweep (dBFS of the tone's peak), from −60 to +18 in 3 dB. */
export const LEVEL_STEPS: readonly number[] = Array.from({ length: 27 }, (_, i) => -60 + 3 * i);

/** A tone whose peak steps through `steps` (dBFS), `stepFrames` a step. */
export function steppedTone(hz: number, steps: readonly number[], stepFrames: number, sr: number): [Float32Array, Float32Array] {
  const n = steps.length * stepFrames;
  const l = new Float32Array(n);
  for (let s = 0; s < steps.length; s++) {
    const amp = 10 ** (steps[s]! / 20);
    for (let i = 0; i < stepFrames; i++) {
      const at = s * stepFrames + i;
      l[at] = amp * Math.sin((2 * Math.PI * hz * at) / sr);
    }
  }
  return [l, l.slice()];
}

/** dB of a linear level (−240 for silence). */
export const dbOf = (x: number) => (x > 0 ? 20 * Math.log10(x) : -240);

/**
 * A hard ceiling in a transfer curve (output peaks by input step, dBFS, the steps 3 dB apart): the top
 * steps whose output stays within `flatDb` of the last over at least `spanDb` of input. Null when the
 * output keeps rising (or falls) at the top: no ceiling.
 */
export function hardCeiling(outDb: readonly number[], steps: readonly number[], flatDb = 0.1, spanDb = 9): { ceilingDb: number; fromDb: number } | null {
  const n = outDb.length;
  if (n < 2) return null;
  const top = outDb[n - 1]!;
  let k = n - 1;
  while (k > 0 && Math.abs(outDb[k - 1]! - top) <= flatDb) k--;
  if (steps[n - 1]! - steps[k]! < spanDb) return null;
  return { ceilingDb: Math.max(...outDb.slice(k)), fromDb: steps[k]! };
}
