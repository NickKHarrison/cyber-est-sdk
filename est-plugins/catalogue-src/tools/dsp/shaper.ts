// 1.1008: an anti-aliased waveshaper for the catalogue (`Shaper4x`), and the curves and antiderivatives
// it runs. Imported from its own file, never `index.ts` (so a plugin that does not use it builds the
// bytes it did).
//
// A curve (a clip, a fold) makes harmonics far above the Nyquist limit, which fold back into the band
// as inharmonic whine: GRITMINER 1.0.3's Soft shape at its default Drive (12 dB) put a 15 kHz tone's
// aliases at -16 dBFS (the add-time checks' EST-C041, docs/releases/1.1007.0.md). Here the curve runs
// **four times oversampled** (two elliptic half-band stages, each a pair of polyphase all-pass chains:
// 6 coefficients at a transition of 0.06, then 3 at 0.13; sound2's, 1.1002) **with first-order
// antiderivative anti-aliasing** (ADAA1): each oversampled sample is the mean of the curve over the
// straight line from the previous input to this one, (F(x) - F(x0)) / (x - x0), F the curve's
// antiderivative; within 1e-6 of each other, the curve at their midpoint.
//
// The half-band filters are minimum phase (flat in level; about 3 samples of delay at low frequencies
// at 48 kHz, more near the top) and ADAA1 is half a (fast) sample late, so a dry signal mixed with the
// shaped one is taken through the same filters and the same two-sample mean: `.dry`. Every state is
// flushed below the toolkit's floor.
//
// The approach (ADAA1, the half-band polyphase all-pass oversampler) follows "DSP for Vibecoders"
// (c) 2026 georgi, MIT licence (sdk/docs/THIRD_PARTY.md); the code is our own.

import { floor, ln } from "est";
import { flush } from "./flush";

/** A rounded clip: tanh's rational (Padé) approximation, exact at ±3 and flat beyond. */
export const SHAPE_SOFT: i32 = 0;
/** A flat clip at ±1. */
export const SHAPE_HARD: i32 = 1;
/** A triangle wavefolder: the identity on [-1, 1], reflected at ±1 (period 4). */
export const SHAPE_FOLD: i32 = 2;

/** x(27 + x²) / (27 + 9x²) on (-3, 3), ±1 beyond: the catalogue's rounded clip. */
export function padeClip(x: f64): f64 {
  if (x >= 3.0) return 1.0;
  if (x <= -3.0) return -1.0;
  const x2 = x * x;
  return x * (27.0 + x2) / (27.0 + 9.0 * x2);
}

/** padeClip's value at 3 of its antiderivative: 1/2 + (4/3)·ln 4. */
const PADE_F3: f64 = 0.5 + 1.3333333333333333 * 1.3862943611198906;

/**
 * padeClip's antiderivative (0 at 0): x(27 + x²)/(27 + 9x²) = x/9 + 24x/(9x² + 27), so
 * F = x²/18 + (4/3)·ln(1 + x²/3) inside ±3, and |x| - 3 + F(3) beyond (the slope 1 there).
 */
export function padeClipAd(x: f64): f64 {
  const a = abs<f64>(x);
  if (a >= 3.0) return a - 3.0 + PADE_F3;
  const x2 = x * x;
  return x2 * 0.05555555555555555 + 1.3333333333333333 * ln(1.0 + x2 * 0.3333333333333333);
}

/** A flat clip at ±1. */
// @ts-ignore: decorator
@inline export function hardClip(x: f64): f64 { return x > 1.0 ? 1.0 : (x < -1.0 ? -1.0 : x); }

/** hardClip's antiderivative (0 at 0): x²/2 inside ±1, |x| - 1/2 beyond. */
export function hardClipAd(x: f64): f64 {
  const a = abs<f64>(x);
  return a <= 1.0 ? 0.5 * x * x : a - 0.5;
}

/** A triangle wavefolder: the identity on [-1, 1], reflected at the edges beyond (period 4). */
export function triFold(x: f64): f64 {
  let t = (x + 1.0) * 0.25;
  t -= floor(t);
  const d = t - 0.5;
  return 1.0 - 4.0 * (d < 0.0 ? -d : d);
}

/**
 * triFold's antiderivative. With u = (x + 1) mod 4: the fold is u - 1 on [0, 2] and 3 - u on [2, 4], so
 * G(u) = u²/2 - u, then -u²/2 + 3u - 4; G(0) = G(2) = G(4) = 0, so it is continuous and periodic (the fold's
 * mean is 0) and differences across any number of periods are exact.
 */
export function triFoldAd(x: f64): f64 {
  const v = x + 1.0;
  const u = v - 4.0 * floor(v * 0.25);
  return u <= 2.0 ? 0.5 * u * u - u : -0.5 * u * u + 3.0 * u - 4.0;
}

/** The curve `shape` at `x`. */
export function shapeOf(shape: i32, x: f64): f64 {
  if (shape == SHAPE_SOFT) return padeClip(x);
  if (shape == SHAPE_HARD) return hardClip(x);
  return triFold(x);
}

/** The curve `shape`'s antiderivative at `x`. */
export function shapeAdOf(shape: i32, x: f64): f64 {
  if (shape == SHAPE_SOFT) return padeClipAd(x);
  if (shape == SHAPE_HARD) return hardClipAd(x);
  return triFoldAd(x);
}

// The two half-band stages' all-pass coefficients (elliptic, polyphase: the even ones one chain, the odd
// ones the other), sound2's (sdk/as/sound2/sat.ts). The first (x1 -> x2): six, a transition of 0.06 of
// the higher rate, over 100 dB of image rejection. The second (x2 -> x4): three, a transition of 0.13.
const H1_0: f64 = 0.054217525755190787; const H1_1: f64 = 0.19679796981431280; const H1_2: f64 = 0.38308732729094908;
const H1_3: f64 = 0.57313641114809133; const H1_4: f64 = 0.74872094443642634; const H1_5: f64 = 0.91429370968501777;
const H2_0: f64 = 0.10867692600415194; const H2_1: f64 = 0.38418353472790739; const H2_2: f64 = 0.76062526976699096;

/**
 * Two chains of first-order all-pass sections, (c + z⁻¹)/(1 + c·z⁻¹): a half-band filter's two polyphase
 * branches. Up: one sample in, `chain(x, 0)` then `chain(x, 1)` out. Down: two samples in (earlier, later),
 * `(chain(later, 0) + chain(earlier, 1)) / 2` out.
 */
export class Halfband {
  private c: StaticArray<f64>;
  private x1: StaticArray<f64>;
  private y1: StaticArray<f64>;
  private count: i32;
  constructor(stage: i32) {
    const n = stage == 1 ? 6 : 3;
    this.c = new StaticArray<f64>(n);
    this.x1 = new StaticArray<f64>(n);
    this.y1 = new StaticArray<f64>(n);
    this.count = n;
    const c = this.c;
    if (stage == 1) {
      unchecked(c[0] = H1_0); unchecked(c[1] = H1_1); unchecked(c[2] = H1_2);
      unchecked(c[3] = H1_3); unchecked(c[4] = H1_4); unchecked(c[5] = H1_5);
    } else {
      unchecked(c[0] = H2_0); unchecked(c[1] = H2_1); unchecked(c[2] = H2_2);
    }
  }
  clear(): void {
    for (let i = 0; i < this.count; i++) { unchecked(this.x1[i] = 0.0); unchecked(this.y1[i] = 0.0); }
  }
  /** Chain `from` (0 or 1) on one sample. */
  // @ts-ignore: decorator
  @inline chain(x: f64, from: i32): f64 {
    let v = x;
    for (let i = from; i < this.count; i += 2) {
      const y = flush(unchecked(this.c[i]) * (v - unchecked(this.y1[i])) + unchecked(this.x1[i]));
      unchecked(this.x1[i] = v);
      unchecked(this.y1[i] = y);
      v = y;
    }
    return v;
  }
  // @ts-ignore: decorator
  @inline down(earlier: f64, later: f64): f64 { return 0.5 * (this.chain(later, 0) + this.chain(earlier, 1)); }
}

/** Four times up and back down: the filters of one path. `up(x)` fills `s0`…`s3` (in time order); `down()` reads them back. */
export class Over4 {
  up1: Halfband = new Halfband(1);
  up2: Halfband = new Halfband(2);
  dn2: Halfband = new Halfband(2);
  dn1: Halfband = new Halfband(1);
  s0: f64 = 0.0;
  s1: f64 = 0.0;
  s2: f64 = 0.0;
  s3: f64 = 0.0;
  clear(): void { this.up1.clear(); this.up2.clear(); this.dn2.clear(); this.dn1.clear(); this.s0 = 0.0; this.s1 = 0.0; this.s2 = 0.0; this.s3 = 0.0; }
  // @ts-ignore: decorator
  @inline up(x: f64): void {
    const a = this.up1.chain(x, 0), b = this.up1.chain(x, 1);
    // One second stage, run on every sample of the first in turn.
    this.s0 = this.up2.chain(a, 0); this.s1 = this.up2.chain(a, 1);
    this.s2 = this.up2.chain(b, 0); this.s3 = this.up2.chain(b, 1);
  }
  // @ts-ignore: decorator
  @inline down(): f64 {
    const a = this.dn2.down(this.s0, this.s1);
    const b = this.dn2.down(this.s2, this.s3);
    return this.dn1.down(a, b);
  }
}

/**
 * The anti-aliased waveshaper: `process(x, gain, bias, shape)` once a sample returns shape(gain·x + bias),
 * four times oversampled with ADAA1; `dry` is then the input through the same filters and the same mean
 * (mix with it, never the raw input, or the two comb). One per channel; allocate it as a field.
 * Aliasing of a 15 kHz tone at -1 dBFS (48 kHz), gain 4 (12 dB), measured by sdk/tests/dspToolkit.test.ts.
 */
export class Shaper4x {
  private wet: Over4 = new Over4();
  private dryPath: Over4 = new Over4();
  private p: f64 = 0.0;
  private fp: f64 = 0.0;
  private ps: i32 = -1;
  private dq: f64 = 0.0;
  /** The input as it went through the same filters and mean: the dry signal to mix with. */
  dry: f64 = 0.0;
  reset(): void { this.wet.clear(); this.dryPath.clear(); this.p = 0.0; this.fp = 0.0; this.ps = -1; this.dq = 0.0; this.dry = 0.0; }
  // @ts-ignore: decorator
  @inline private f(v: f64, shape: i32): f64 {
    // A change of shape restarts the mean from this input's own antiderivative (no step through two curves).
    if (shape != this.ps) { this.ps = shape; this.p = v; this.fp = shapeAdOf(shape, v); return shapeOf(shape, v); }
    const fv = shapeAdOf(shape, v);
    const d = v - this.p;
    const y = abs<f64>(d) > 1e-6 ? (fv - this.fp) / d : shapeOf(shape, 0.5 * (v + this.p));
    this.p = v;
    this.fp = fv;
    return y;
  }
  process(x: f64, gain: f64, bias: f64, shape: i32): f64 {
    const w = this.wet;
    w.up(x);
    w.s0 = this.f(gain * w.s0 + bias, shape);
    w.s1 = this.f(gain * w.s1 + bias, shape);
    w.s2 = this.f(gain * w.s2 + bias, shape);
    w.s3 = this.f(gain * w.s3 + bias, shape);
    const d = this.dryPath;
    d.up(x);
    // ADAA1 on a straight line is the mean of two neighbours: the dry path gets the same.
    const q = this.dq;
    const e0 = d.s0, e1 = d.s1, e2 = d.s2, e3 = d.s3;
    d.s0 = 0.5 * (e0 + q); d.s1 = 0.5 * (e1 + e0); d.s2 = 0.5 * (e2 + e1); d.s3 = 0.5 * (e3 + e2);
    this.dq = flush(e3);
    this.p = flush(this.p);
    this.dry = d.down();
    return w.down();
  }
}
