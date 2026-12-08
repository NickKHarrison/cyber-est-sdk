// sound2's level tools: sound1's memoryless saturation functions, a bit crusher, a compressor with a
// soft knee in decibels, a limiter with true lookahead, and the small helpers (mix, pan). The
// anti-aliased saturation blocks are in sat.ts. The quadratic knee, the dB-domain ballistics and the
// lookahead's sliding-window peak follow "DSP for Vibecoders" (c) 2026 georgi, MIT licence
// (sdk/docs/THIRD_PARTY.md); the code is our own.

import { clamp, exp, ln } from "est";
import { Block, sampleRate } from "./core";
import { quiet, tanPiFast, tanhFast } from "./fast";

/**
 * A soft clip: follows the input when quiet, rounds off towards ±1 and never passes it. Memoryless,
 * as sound1's, so it aliases on loud, bright input: `SoftClip` (sat.ts) is the anti-aliased block.
 */
// @ts-ignore: decorator
@inline export function softClip(x: f64): f64 { return tanhFast(x); }

/**
 * Saturation, from a little warmth to heavy distortion: `amount` 0 to 1. A full-scale input stays at
 * full scale, so turning it up makes the sound denser, not painfully louder. The output is within ±1.
 * Memoryless, as sound1's (the same curve), so it aliases on loud, bright input: the `Drive` block
 * (sat.ts) is the anti-aliased one: a 15 kHz tone at -1 dBFS, amount 0.25, aliases at -76 dBFS there and
 * at -10 dBFS here.
 */
export function drive(x: f64, amount: f64): f64 {
  const a = amount > 0.0 ? (amount < 1.0 ? amount : 1.0) : 0.0;
  const g = 1.0 + a * a * 40.0;
  const y = tanhFast(x * g) / tanhFast(g);
  // An input past full scale would come out past ±1 (by up to 1.31 at no drive): held at ±1.
  return y > 1.0 ? 1.0 : (y < -1.0 ? -1.0 : y);
}

/** `dry` and `wet` mixed: `amount` 0 is all dry, 1 all wet. */
// @ts-ignore: decorator
@inline export function mix(dry: f64, wet: f64, amount: f64): f64 { return dry + (wet - dry) * amount; }
/** The left gain for a pan position -1 (left) to 1 (right); the centre is 1. */
export function panLeft(pan: f64): f64 { return Math.sqrt(1.0 - clamp(pan, -1.0, 1.0)); }
/** The right gain for a pan position. */
export function panRight(pan: f64): f64 { return Math.sqrt(1.0 + clamp(pan, -1.0, 1.0)); }

/** A bit crusher: `process(x, bits, rateHz)`: fewer bits is grittier (1 to 16), a lower rate is more robotic. */
export class Crusher extends Block {
  private held: f64 = 0.0;
  private count: f64 = 1.0;
  constructor() { super(); }
  reset(): void { this.held = 0.0; this.count = 1.0; }
  process(x: f64, bits: f64, rateHz: f64 = 48000.0): f64 {
    this.count += clamp(rateHz, 20.0, sampleRate()) / sampleRate();
    if (this.count >= 1.0) {
      this.count -= 1.0;
      // A whole number of steps (bits between two whole numbers too), so a full-scale input rounds to full scale, not past it.
      const steps = <f64><i64>(exp(clamp(bits, 1.0, 16.0) * 0.6931471805599453) * 0.5 + 0.5);
      const v = x * steps;
      const f = <f64><i64>v;
      this.held = (v - f >= 0.5 ? f + 1.0 : v - f <= -0.5 ? f - 1.0 : f) / steps;
    }
    return this.held;
  }
}

/** dB per natural-log unit (20 / ln 10) and its inverse. */
const DB_PER_LN: f64 = 8.685889638065035;
const LN_PER_DB: f64 = 0.11512925464970229;

/**
 * A compressor. `const g = this.comp.gain(l, r, thresholdDb, ratio);` then multiply both sides by `g`:
 * what is louder than the threshold is turned down by the ratio (4 means 4:1). `attack` and `release`
 * in seconds (the time to 63 % of a change). `knee` is the width in dB of the soft knee around the
 * threshold (6 by default, 0 a hard knee); `sidechainHz` a high-pass on what the compressor listens to
 * (90 Hz by default, so a bass note does not pump the mix; 0 turns it off).
 *
 * Linked stereo: one gain for both sides, from the louder. The level is read in decibels, the knee is
 * quadratic (value and slope continuous), and the gain moves in decibels, so it recovers smoothly.
 */
export class Compressor extends Block {
  /** The gain now, in dB (0 or less). */
  private gr: f64 = 0.0;
  private aIn: f64 = -1.0;
  private rIn: f64 = -1.0;
  private aC: f64 = 1.0;
  private rC: f64 = 1.0;
  private hpHz: f64 = -1.0;
  private hpG: f64 = 0.0;
  private hpA1: f64 = 0.0;
  private hpA2: f64 = 0.0;
  private l1: f64 = 0.0;
  private l2: f64 = 0.0;
  private r1: f64 = 0.0;
  private r2: f64 = 0.0;
  constructor() { super(); }
  reset(): void { this.gr = 0.0; this.l1 = 0.0; this.l2 = 0.0; this.r1 = 0.0; this.r2 = 0.0; }
  prepare(): void { this.aIn = -1.0; this.rIn = -1.0; this.hpHz = -1.0; }

  /** A Butterworth high-pass (a state-variable filter, k = √2) on the listening side only. */
  // @ts-ignore: decorator
  @inline private hp(x: f64, left: bool): f64 {
    const s1 = left ? this.l1 : this.r1, s2 = left ? this.l2 : this.r2;
    const v3 = x - s2;
    const v1 = this.hpA1 * s1 + this.hpA2 * v3;
    const v2 = s2 + this.hpA2 * s1 + this.hpG * this.hpA2 * v3;
    const n1 = quiet(2.0 * v1 - s1), n2 = quiet(2.0 * v2 - s2);
    if (left) { this.l1 = n1; this.l2 = n2; } else { this.r1 = n1; this.r2 = n2; }
    return x - 1.4142135623730951 * v1 - v2;
  }

  gain(l: f64, r: f64, thresholdDb: f64, ratio: f64, attack: f64 = 0.01, release: f64 = 0.15, knee: f64 = 6.0, sidechainHz: f64 = 90.0): f64 {
    const sr = sampleRate();
    if (attack != this.aIn) { this.aIn = attack; this.aC = 1.0 - exp(-1.0 / (clamp(attack, 0.0001, 2.0) * sr)); }
    if (release != this.rIn) { this.rIn = release; this.rC = 1.0 - exp(-1.0 / (clamp(release, 0.005, 5.0) * sr)); }
    let xl = l, xr = r;
    if (sidechainHz > 0.0) {
      if (sidechainHz != this.hpHz) {
        this.hpHz = sidechainHz;
        const g = tanPiFast(clamp(sidechainHz, 10.0, 0.45 * sr) / sr);
        this.hpG = g;
        this.hpA1 = 1.0 / (1.0 + g * (g + 1.4142135623730951));
        this.hpA2 = g * this.hpA1;
      }
      xl = this.hp(l, true);
      xr = this.hp(r, false);
    }
    const al = abs<f64>(xl), ar = abs<f64>(xr);
    const x = al > ar ? al : ar;
    const t = clamp(thresholdDb, -80.0, 0.0);
    const w = knee > 0.0 ? (knee < 24.0 ? knee : 24.0) : 0.0;
    const rt = ratio > 1.0 ? ratio : 1.0;
    // The level the knee starts at: under it nothing is turned down (and no logarithm is taken).
    let target = 0.0;
    if (rt > 1.0 && x > 0.0 && x > exp((t - 0.5 * w) * LN_PER_DB)) target = Compressor.curveDb(ln(x) * DB_PER_LN, t, rt, w);
    const g0 = this.gr;
    let g1 = g0 + (target - g0) * (target < g0 ? this.aC : this.rC);
    if (g1 > -1e-9) g1 = 0.0;
    this.gr = g1;
    return g1 == 0.0 ? 1.0 : exp(g1 * LN_PER_DB);
  }

  /** The static curve: the gain in dB for a level `xDb` (a threshold, ratio and knee width in dB). */
  static curveDb(xDb: f64, t: f64, ratio: f64, w: f64): f64 {
    const over = xDb - t;
    if (2.0 * over <= -w) return 0.0;
    if (2.0 * over >= w) return over * (1.0 / ratio - 1.0);
    const k = over + 0.5 * w;
    return (1.0 / ratio - 1.0) * k * k / (2.0 * w);
  }
  tail(): f64 { return 0.0; }
}

/** The limiter's ring: room for its longest lookahead (10 ms) at 96 kHz, and the next power of two. */
const LIM_RING: i32 = 1024;
const LIM_MASK: i32 = LIM_RING - 1;
/** The longest lookahead (seconds). */
const LIM_MOST: f64 = 0.01;

/**
 * A limiter: nothing passes the ceiling. Two ways to use it:
 *
 * - `const g = this.limiter.gain(l, r, ceilingDb);` then multiply both sides by `g` (sound1's way): the
 *   gain falls at once to what the loudest side needs and recovers smoothly (in dB, about 80 ms). No
 *   lookahead, no latency.
 * - Made with a lookahead, `new Limiter(0.003)` (seconds, up to 0.01): `this.limiter.process(l, r,
 *   ceilingDb)`, then read `.l` and `.r`. The sound comes out that much later, the gain having come
 *   down smoothly over the lookahead before a peak arrives, so a transient is held without a click.
 *   The kit reports the delay to the host (the plugin's latency), which lines the track up.
 *
 * Either way the output never passes the ceiling. Stereo is linked (one gain, from the louder side).
 */
export class Limiter extends Block {
  private ahead: f64;
  private n: i32 = 0;
  private rC: f64 = 0.0;
  // `gain`'s state: the gain now, in dB.
  private gDb0: f64 = 0.0;
  // `process`'s state.
  private dl: usize = 0;
  private dr: usize = 0;
  private qv: usize = 0;
  private qi: usize = 0;
  private boxv: usize = 0;
  private head: i32 = 0;
  private tailQ: i32 = 0;
  private count: i64 = 0;
  private at: i32 = 0;
  private sum: f64 = 0.0;
  private gDb: f64 = 0.0;
  l: f64 = 0.0;
  r: f64 = 0.0;
  constructor(lookahead: f64 = 0.0) { super(); this.ahead = lookahead > 0.0 ? (lookahead < LIM_MOST ? lookahead : LIM_MOST) : 0.0; }
  prepare(): void {
    this.rC = exp(-1.0 / (0.08 * sampleRate()));
    const n = <i32>(this.ahead * sampleRate() + 0.5);
    this.n = n < LIM_RING - 4 ? n : LIM_RING - 4;
    if (this.dl == 0) {
      this.dl = heap.alloc(<usize>LIM_RING << 3);
      this.dr = heap.alloc(<usize>LIM_RING << 3);
      this.qv = heap.alloc(<usize>LIM_RING << 3);
      this.qi = heap.alloc(<usize>LIM_RING << 3);
      this.boxv = heap.alloc(<usize>LIM_RING << 3);
    }
    this.reset();
  }
  reset(): void {
    this.gDb0 = 0.0;
    this.gDb = 0.0;
    this.l = 0.0; this.r = 0.0;
    if (this.dl == 0) return;
    const bytes = <usize>LIM_RING << 3;
    memory.fill(this.dl, 0, bytes);
    memory.fill(this.dr, 0, bytes);
    memory.fill(this.qi, 0, bytes);
    memory.fill(this.qv, 0, bytes);
    // The box holds the last n + 1 gains, all 1 to begin with.
    for (let i = 0; i < LIM_RING; i++) store<f64>(this.boxv + (<usize>i << 3), 1.0);
    this.sum = <f64>(this.n + 1);
    this.head = 0; this.tailQ = 0; this.count = 0; this.at = 0;
  }
  /** The lookahead in frames (0 without one): the kit reports it as the plugin's latency. */
  latency(): i32 { return this.n; }
  /** Its delayed sound still comes out after the input stops. */
  tail(): f64 { return this.ahead > 0.0 ? <f64>this.n / sampleRate() + 0.001 : 0.0; }

  /** The gain in dB that recovers from `gDb` towards what `need` (a gain, 1 or less) allows: down at once, up smoothly in dB. */
  // @ts-ignore: decorator
  @inline private follow(gDb: f64, need: f64): f64 {
    const to = need < 1.0 ? ln(need) * DB_PER_LN : 0.0;
    if (to <= gDb) return to;
    const g = to + (gDb - to) * this.rC;
    return g > -1e-9 ? 0.0 : g;
  }

  gain(l: f64, r: f64, ceilingDb: f64 = -1.0): f64 {
    const al = abs<f64>(l), ar = abs<f64>(r);
    const x = al > ar ? al : ar;
    const c = exp(clamp(ceilingDb, -40.0, 0.0) * LN_PER_DB);
    const need = x > c ? c / x : 1.0;
    const gDb = this.follow(this.gDb0, need);
    this.gDb0 = gDb;
    if (gDb == 0.0) return 1.0;
    const g = exp(gDb * LN_PER_DB);
    // Rounding in exp(ln(·)) could land one step over what is needed.
    return g < need ? g : need;
  }

  process(l: f64, r: f64, ceilingDb: f64 = -1.0): void {
    if (this.dl == 0) { this.l = 0.0; this.r = 0.0; return; }
    const n = this.n;
    const al = abs<f64>(l), ar = abs<f64>(r);
    const x = al > ar ? al : ar;
    const c = exp(clamp(ceilingDb, -40.0, 0.0) * LN_PER_DB);
    const need = x > c ? c / x : 1.0;
    // The least gain needed over the last n + 1 samples: a monotonic queue (each sample in and out once).
    const now = this.count;
    let t = this.tailQ;
    while (t != this.head) {
      const p = (t - 1) & LIM_MASK;
      if (load<f64>(this.qv + (<usize>p << 3)) < need) break;
      t = p;
    }
    store<f64>(this.qv + (<usize>t << 3), need);
    store<i64>(this.qi + (<usize>t << 3), now);
    this.tailQ = (t + 1) & LIM_MASK;
    while (load<i64>(this.qi + (<usize>this.head << 3)) <= now - <i64>(n + 1)) this.head = (this.head + 1) & LIM_MASK;
    const held = load<f64>(this.qv + (<usize>this.head << 3));
    this.count = now + 1;
    // Recovery in dB; never above what the window needs.
    const gDb = this.follow(this.gDb, held);
    this.gDb = gDb;
    let gs = gDb == 0.0 ? 1.0 : exp(gDb * LN_PER_DB);
    if (gs > held) gs = held;
    // The mean of the last n + 1 of those: each is at most what the sample leaving the delay needs, so
    // the mean is too, and the gain glides down over the lookahead instead of jumping.
    const a = this.at;
    const out = (a - n) & LIM_MASK;
    const old = (a - n - 1) & LIM_MASK;
    this.sum += gs - load<f64>(this.boxv + (<usize>old << 3));
    store<f64>(this.boxv + (<usize>a << 3), gs);
    store<f64>(this.dl + (<usize>a << 3), l);
    store<f64>(this.dr + (<usize>a << 3), r);
    // Added and taken away for ever, the sum would drift: counted afresh once a lap.
    if (a == LIM_MASK) {
      let s = 0.0;
      for (let i = 0; i <= n; i++) s += load<f64>(this.boxv + (<usize>((a - i) & LIM_MASK) << 3));
      this.sum = s;
    }
    this.at = (a + 1) & LIM_MASK;
    const g = this.sum / <f64>(n + 1);
    const yl = load<f64>(this.dl + (<usize>out << 3)) * g, yr = load<f64>(this.dr + (<usize>out << 3)) * g;
    // The arithmetic holds the ceiling; this only catches a last rounding step.
    this.l = yl > c ? c : (yl < -c ? -c : yl);
    this.r = yr > c ? c : (yr < -c ? -c : yr);
  }
}
