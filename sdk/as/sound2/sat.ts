// sound2's anti-aliased saturation: `Drive`, `SoftClip` and the DC blocker `DcBlock`.
//
// A curve like tanh makes harmonics far above the Nyquist limit, which fold back into the audible band
// as inharmonic whine (sound1's memoryless `drive` at 15 kHz, -1 dBFS, 48 kHz: aliases at -8 to -21
// dBFS). Measured three ways at amount 0.25 (docs/releases/1.1002.0.md): first-order antiderivative
// anti-aliasing (ADAA1) alone took them to about -24 dBFS; twice oversampled with ADAA1 to about -36;
// four times oversampled with ADAA1 (two half-band stages, each a pair of all-pass chains) to -76 dBFS
// (-97 at amount 0.1, -51 at 1), for 24 one-multiply all-pass sections and one exp and one ln a
// quarter-sample (none for a quiet signal). Four times it is.
//
// ADAA1: each oversampled sample is the mean of tanh over the straight line from the previous input
// to this one, (F(x) − F(x₋₁)) / (x − x₋₁), with F(x) = ln cosh x written as |x| + ln(1 + e^(−2|x|)) − ln 2,
// which cannot overflow (ln(cosh x) does past |x| ≈ 710). When two inputs are within 1e-6 the mean is
// tanh at their midpoint. The half-band filters are elliptic (minimum phase): flat in level, a few
// samples of delay at low frequencies (about 3 at 48 kHz) and more near the top, so a dry signal mixed
// with the driven one is taken through the same filters: `.dry`.
//
// The approach (ADAA1 with the overflow-proof ln cosh, the half-band polyphase all-pass oversampler,
// the DC blocker's coefficient) follows "DSP for Vibecoders" (c) 2026 georgi, MIT licence
// (sdk/docs/THIRD_PARTY.md); the code is our own.

import { exp, ln } from "est";
import { Block, sampleRate } from "./core";
import { quiet } from "./fast";

const LN2: f64 = 0.6931471805599453;

/** tanh(x), to a few ulps (the derivative ADAA's F really has): never overflows. */
export function tanhExact(x: f64): f64 {
  const a = abs<f64>(x);
  const e = exp(-2.0 * a);
  const y = (1.0 - e) / (1.0 + e);
  return x < 0.0 ? -y : y;
}

/**
 * ln(cosh x), written so it cannot overflow: |x| + ln(1 + e^(−2|x|)) − ln 2. Under 0.05 its series
 * x²/2 − x⁴/12 + x⁶/45 − 17x⁸/2520 instead (the long form's three terms of about 0.69 would cancel to a
 * few parts in 1e8 there; the series' error is under 1e-16, and it needs no exp or ln).
 */
export function lnCosh(x: f64): f64 {
  const a = abs<f64>(x);
  if (a < 0.05) {
    const x2 = a * a;
    return x2 * (0.5 + x2 * (-0.08333333333333333 + x2 * (0.022222222222222223 - x2 * 0.006746031746031746)));
  }
  return a + ln(1.0 + exp(-2.0 * a)) - LN2;
}

/**
 * One step of ADAA1 tanh for a caller that keeps its own state: the mean of tanh between `prev` and
 * `x`, given `fPrev` = lnCosh(prev) and `fNow` = lnCosh(x).
 */
// @ts-ignore: decorator
@inline export function adaaTanh(x: f64, prev: f64, fNow: f64, fPrev: f64): f64 {
  const d = x - prev;
  return abs<f64>(d) > 1e-6 ? (fNow - fPrev) / d : tanhExact(0.5 * (x + prev));
}

// The two half-band stages' all-pass coefficients (elliptic, polyphase: the even ones one chain, the
// odd ones the other). The first (48 → 96 kHz at 48 kHz): six, a transition of 0.06 of the higher rate,
// over 100 dB of image rejection. The second (96 → 192 kHz): three, a transition of 0.13 (it only has to
// pass what the first passed).
const H1_0: f64 = 0.054217525755190787; const H1_1: f64 = 0.19679796981431280; const H1_2: f64 = 0.38308732729094908;
const H1_3: f64 = 0.57313641114809133; const H1_4: f64 = 0.74872094443642634; const H1_5: f64 = 0.91429370968501777;
const H2_0: f64 = 0.10867692600415194; const H2_1: f64 = 0.38418353472790739; const H2_2: f64 = 0.76062526976699096;

/**
 * Two chains of first-order all-pass sections, (c + z⁻¹)/(1 + c·z⁻¹) at the higher rate's half: a
 * half-band filter's two polyphase branches. Up: one sample in, `a(x)` then `b(x)` out (in that order).
 * Down: two samples in (earlier, later), `(a(later) + b(earlier)) / 2` out. Not a block: its owner
 * clears it.
 */
class Halfband {
  private c: StaticArray<f64>;
  private x1: StaticArray<f64>;
  private y1: StaticArray<f64>;
  /** Sections of chain a: 0, 2, 4 …; chain b: 1, 3, 5 …. */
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
  /** Chain `from` (0: a, 1: b) on one sample. */
  // @ts-ignore: decorator
  @inline chain(x: f64, from: i32): f64 {
    let v = x;
    for (let i = from; i < this.count; i += 2) {
      const y = quiet(unchecked(this.c[i]) * (v - unchecked(this.y1[i])) + unchecked(this.x1[i]));
      unchecked(this.x1[i] = v);
      unchecked(this.y1[i] = y);
      v = y;
    }
    return v;
  }
  // @ts-ignore: decorator
  @inline down(earlier: f64, later: f64): f64 { return 0.5 * (this.chain(later, 0) + this.chain(earlier, 1)); }
}

/** Four times up and back down: the filters of one path (the driven one, or the dry one beside it). */
class Over4 {
  up1: Halfband = new Halfband(1);
  up2: Halfband = new Halfband(2);
  dn2: Halfband = new Halfband(2);
  dn1: Halfband = new Halfband(1);
  clear(): void { this.up1.clear(); this.up2.clear(); this.dn2.clear(); this.dn1.clear(); }
  /** The input up four times into `s0`…`s3` (in time order). */
  s0: f64 = 0.0;
  s1: f64 = 0.0;
  s2: f64 = 0.0;
  s3: f64 = 0.0;
  // @ts-ignore: decorator
  @inline up(x: f64): void {
    const a = this.up1.chain(x, 0), b = this.up1.chain(x, 1);
    // One second stage, run on every sample of the first in turn (never split between two).
    this.s0 = this.up2.chain(a, 0); this.s1 = this.up2.chain(a, 1);
    this.s2 = this.up2.chain(b, 0); this.s3 = this.up2.chain(b, 1);
  }
  /** `s0`…`s3` back down to one sample. */
  // @ts-ignore: decorator
  @inline down(): f64 {
    const a = this.dn2.down(this.s0, this.s1);
    const b = this.dn2.down(this.s2, this.s3);
    return this.dn1.down(a, b);
  }
}

/**
 * A DC blocker: takes away 0 Hz (and next to nothing else: −3 dB at `hz`, 7 by default). After an
 * asymmetric curve, which leaves the waveform off centre. `this.dc.process(x)`.
 * y = x − x₋₁ + R·y₋₁ with R = e^(−2π·hz/rate), the same at every rate.
 */
export class DcBlock extends Block {
  private x1: f64 = 0.0;
  private y1: f64 = 0.0;
  private hz: f64 = -1.0;
  private r: f64 = 0.999;
  constructor() { super(); }
  reset(): void { this.x1 = 0.0; this.y1 = 0.0; }
  prepare(): void { this.hz = -1.0; }
  process(x: f64, hz: f64 = 7.0): f64 {
    if (hz != this.hz) {
      this.hz = hz;
      const f = hz > 1.0 ? (hz < 40.0 ? hz : 40.0) : 1.0;
      this.r = exp(-6.283185307179586 * f / sampleRate());
    }
    const y = quiet(x - this.x1 + this.r * this.y1);
    this.x1 = x;
    this.y1 = y;
    return y;
  }
  /** To −60 dB: 6.9 time constants of 1/(2π·hz). */
  tail(): f64 { const f = this.hz > 1.0 ? this.hz : 7.0; return 6.907755278982137 / (6.283185307179586 * f); }
}

/** A plain DC blocker (not a block: its owner clears it). */
class Dc {
  x1: f64 = 0.0;
  y1: f64 = 0.0;
  // @ts-ignore: decorator
  @inline run(x: f64, r: f64): f64 { const y = quiet(x - this.x1 + r * this.y1); this.x1 = x; this.y1 = y; return y; }
  clear(): void { this.x1 = 0.0; this.y1 = 0.0; }
}

/** What `Drive` and `SoftClip` share: four times oversampled ADAA1 tanh, with a dry path beside it. */
abstract class Saturator extends Block {
  private wet: Over4 = new Over4();
  private dryPath: Over4 = new Over4();
  private dcWet: Dc = new Dc();
  private dcDry: Dc = new Dc();
  private dcR: f64 = 0.999;
  private p: f64 = 0.0;
  private fp: f64 = 0.0;
  private dq: f64 = 0.0;
  /** The input as it went through the same filters (and DC blocker): mix this with the output, never the raw input. */
  dry: f64 = 0.0;
  constructor() { super(); }
  prepare(): void { this.dcR = exp(-6.283185307179586 * 7.0 / sampleRate()); }
  reset(): void { this.wet.clear(); this.dryPath.clear(); this.dcWet.clear(); this.dcDry.clear(); this.p = 0.0; this.fp = 0.0; this.dq = 0.0; this.dry = 0.0; }
  // @ts-ignore: decorator
  @inline private f(v: f64): f64 {
    const fv = lnCosh(v);
    const y = adaaTanh(v, this.p, fv, this.fp);
    this.p = v;
    this.fp = fv;
    return y;
  }
  /**
   * tanh(g·x + b) − tanh(b), anti-aliased. With a bias the curve is asymmetric and leaves DC: then the
   * DC blocker takes it away, faded in over the first 0.05 of bias (so the bias can move through 0
   * without a step, and with none the sound is not filtered at all). The dry path gets the same.
   */
  protected run(x: f64, g: f64, b: f64): f64 {
    const w = this.wet;
    w.up(x);
    const tb = b != 0.0 ? tanhExact(b) : 0.0;
    w.s0 = this.f(g * w.s0 + b) - tb;
    w.s1 = this.f(g * w.s1 + b) - tb;
    w.s2 = this.f(g * w.s2 + b) - tb;
    w.s3 = this.f(g * w.s3 + b) - tb;
    const d = this.dryPath;
    d.up(x);
    // ADAA1 is the mean over each step, which for a straight line is the mean of two neighbours (half a
    // step late, a gentle top cut): the dry path gets the same, so the two line up exactly.
    const q = this.dq;
    const e0 = d.s0, e1 = d.s1, e2 = d.s2, e3 = d.s3;
    d.s0 = 0.5 * (e0 + q); d.s1 = 0.5 * (e1 + e0); d.s2 = 0.5 * (e2 + e1); d.s3 = 0.5 * (e3 + e2);
    this.dq = e3;
    const m = abs<f64>(b) * 20.0;
    const blend = m < 1.0 ? m : 1.0;
    const yw = w.down(), yd = d.down();
    // Both blockers run always, so the fade never meets a cold one.
    const bw = this.dcWet.run(yw, this.dcR), bd = this.dcDry.run(yd, this.dcR);
    this.dry = yd + (bd - yd) * blend;
    return yw + (bw - yw) * blend;
  }
  /** The DC blocker's ring (the filters' is under a millisecond). */
  tail(): f64 { return 0.16; }
}

/**
 * Saturation, from a little warmth to heavy distortion, anti-aliased: `this.drive.process(x, amount)`
 * once a sample, `amount` 0 to 1 (sound1's `drive` curve, tanh(g·x)/tanh(g), g = 1 + 40·amount²). A
 * full-scale input stays near full scale. `bias` (−1 to 1, 0 by default) tilts the curve for even
 * harmonics (a warmer, tube-like edge); the DC that leaves is taken away. For a dry/wet mix use
 * `this.drive.dry` as the dry signal: `mix(this.drive.dry, wet, amount)` (the filters delay the driven
 * sound by about 3 samples at low frequencies; the dry is delayed the same, so nothing combs).
 * A full-scale sine stays within ±1.01 at every amount; the edges of a naive (not band-limited)
 * square ring up to a third over, as anything band-limited does.
 */
export class Drive extends Saturator {
  constructor() { super(); }
  process(x: f64, amount: f64, bias: f64 = 0.0): f64 {
    const a = amount > 0.0 ? (amount < 1.0 ? amount : 1.0) : 0.0;
    const g = 1.0 + a * a * 40.0;
    const b = bias > -1.0 ? (bias < 1.0 ? bias : 1.0) : -1.0;
    return this.run(x, g, b) / tanhExact(g);
  }
}

/**
 * A soft clip, anti-aliased: `this.clip.process(x)`: follows the input when quiet and rounds off
 * towards ±1 (tanh). `this.clip.dry` is the input through the same filters, for a parallel mix.
 */
export class SoftClip extends Saturator {
  constructor() { super(); }
  process(x: f64): f64 { return this.run(x, 1.0, 0.0); }
}
