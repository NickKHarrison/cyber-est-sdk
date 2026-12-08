/**
 * 1.1002.0: sound2, the second AssemblyScript sound kit (sdk/as/sound2), measured against sound1 and
 * against the formulas it claims, at 44.1, 48 and 96 kHz where the rate matters:
 *
 * - `Drive` and `SoftClip` (four times oversampled ADAA1 tanh): a 15 kHz tone at −1 dBFS at 48 kHz, the
 *   alias spurs in dBFS, sound1's memoryless `drive` beside it; the dry path lined up with the driven
 *   one; a bias's DC taken away (`DcBlock`).
 * - The delay lines' cubic Hermite read: the loss at a fraction of 0.5 against the straight line's, each
 *   held to its formula.
 * - The compressor's static curve within ±0.2 dB of the quadratic-knee formula from −60 to +18 dBFS,
 *   its sidechain high-pass, its attack and release in dB.
 * - The lookahead limiter never above its ceiling on a set of transients, its latency what it reports.
 * - Every block of sound2 after a 0 dBFS impulse: no value that is not a number, no subnormal, and what
 *   feeds back ends at exactly 0.
 *
 * The probe (sdk/as/sound2/test/probe) holds sound2's blocks (ops below 100) and sound1's (100 and up)
 * in one module. `SOUND2_REPORT=1` prints the figures the release file quotes.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAsc } from '../packages/tools/src/index';
import { repo } from './helpers';

const PROBE = 'sdk/as/sound2/test/probe';
const RATES = [44100, 48000, 96000];
const REPORT = process.env.SOUND2_REPORT === '1';
const tmp = mkdtempSync(join(tmpdir(), 'est-sound2-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

type Fn = (...a: number[]) => number;
let probe: WebAssembly.Module;

beforeAll(() => {
  const asc = findAsc(repo(PROBE));
  expect(asc, 'asc (the assemblyscript dev dependency)').toBeTruthy();
  const out = join(tmp, 'probe.wasm');
  const r = spawnSync(asc!, ['index.ts', '--config', 'asconfig.json', '--target', 'release', '--outFile', out], { cwd: repo(PROBE), encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  probe = new WebAssembly.Module(new Uint8Array(readFileSync(out)) as BufferSource);
  expect(WebAssembly.Module.imports(probe)).toEqual([]);
}, 120_000);

const OP = {
  sine: 1, saw: 2, square: 3, pulse: 4, triangle: 5, fm: 7, white: 10, pink: 11, tableSaw: 14,
  lfoRandom: 24, lowpass: 30, highpass: 31, bandpass: 32, notch: 33, poleLow: 34, poleHigh: 35, smooth: 36,
  delay: 50, echo: 51, pong: 52, reverb: 53, chorus: 54, flanger: 55, crusher: 60, comp: 61, limiter: 62,
  drive: 63, softClip: 64, look: 65, driveBlock: 66, clipBlock: 67, dc: 68, lookWide: 69,
  delay1: 150, comp1: 161, limiter1: 162, drive1: 163, softClip1: 164,
} as const;
const IN = { none: 0, impulse: 1, noise: 2, sine: 3, square: 4, line: 5, corners: 6, dc: 7 } as const;
type Setting = number | [number, number, number, number?];

interface Stats { peak: number; bad: number; sub: number; lastNonZero: number; aux: number; min: number; peakR: number }
interface Kit {
  P: Record<string, Fn>;
  rate: number;
  set(...v: Setting[]): void;
  input(kind: number, amp?: number, len?: number, hz?: number): void;
  run(op: number, n: number): Stats;
  out(n: number, from?: number): Float64Array;
  outR(n: number, from?: number): Float64Array;
  again(rate?: number): void;
}
function kit(rate: number): Kit {
  const inst = new WebAssembly.Instance(probe, {});
  const P = inst.exports as unknown as Record<string, Fn>;
  const mem = inst.exports.memory as WebAssembly.Memory;
  P.init!(rate);
  const put = (i: number, s: Setting) => { if (typeof s === 'number') P.setP!(i, 0, s, 0, 0); else P.setP!(i, s[0], s[1], s[2], s[3] ?? 0); };
  const self: Kit = {
    P, rate,
    set: (...v) => { for (let i = 0; i < 4; i++) put(i, v[i] ?? 0); },
    input: (kind, amp = 1, len = -1, hz = 0) => { P.setInput!(kind, amp, len); put(7, hz); },
    run: (op, n) => {
      P.run!(op, n);
      const s = (i: number) => P.stat!(i);
      return { peak: s(0), bad: s(1), sub: s(2), lastNonZero: s(4), aux: s(10), min: s(11), peakR: s(12) };
    },
    out: (n, from = 0) => new Float64Array(mem.buffer, P.output_ptr!() + from * 8, n).slice(),
    outR: (n, from = 0) => new Float64Array(mem.buffer, P.output_r_ptr!() + from * 8, n).slice(),
    again: to => { if (to !== undefined) self.rate = to; P.again!(self.rate); P.setWatch!(1e300, 0); P.setInput!(0, 1, -1); P.setComp!(6, 90); },
  };
  return self;
}

const db = (x: number) => 20 * Math.log10(Math.abs(x));
function rms(a: ArrayLike<number>, from = 0, to = a.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / (to - from));
}
function spectrum(x: ArrayLike<number>): Float64Array {
  const n = x.length;
  const re = Float64Array.from(x as ArrayLike<number>), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]!; re[i] = re[j]!; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half;
        const vr = re[b]! * cr - im[b]! * ci, vi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - vr; im[b] = im[a]! - vi; re[a] = re[a]! + vr; im[a] = im[a]! + vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const m = new Float64Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) m[i] = Math.hypot(re[i]!, im[i]!) * 2 / n;
  return m;
}
const FFT = 65536;
/** The loudest bin that is not a harmonic of `bin`, in dBFS (a harmonic of 15 kHz past the first is above 24 kHz: every such bin is an alias). */
function aliasDbfs(x: ArrayLike<number>, bin: number): { alias: number; fundamental: number } {
  const m = spectrum(x);
  let worst = 0;
  for (let i = 1; i < m.length; i++) if (i % bin !== 0 && m[i]! > worst) worst = m[i]!;
  return { alias: db(worst), fundamental: db(m[bin]!) };
}

// --- The anti-aliased saturation -----------------------------------------------------------------------

describe('sound2: anti-aliased saturation (Drive, SoftClip)', () => {
  let k: Kit;
  beforeAll(() => { k = kit(48000); });
  const tone15 = () => { const bin = Math.round(15000 * FFT / 48000); return { bin, hz: bin * 48000 / FFT }; };
  const aliasOf = (op: number, settings: Setting[]) => {
    const { bin, hz } = tone15();
    k.again(48000); k.set(...settings); k.input(IN.sine, 10 ** (-1 / 20), -1, hz);
    k.run(op, FFT + 8192);
    return aliasDbfs(k.out(FFT, 8192), bin);
  };

  it('a 15 kHz tone at −1 dBFS, 48 kHz: Drive\'s aliases are 40 dB and more under sound1\'s drive at every amount, and under −70 dBFS up to a quarter', () => {
    const rows: string[] = [];
    // Measured at 1.1002.0 (dBFS): sound1 −20, −10, −8, −8; sound2 −96, −76, −54, −50.
    const most: Record<number, number> = { 0.1: -90, 0.25: -70, 0.5: -50, 1: -46 };
    for (const amount of [0.1, 0.25, 0.5, 1]) {
      const one = aliasOf(OP.drive1, [amount]);
      const two = aliasOf(OP.driveBlock, [amount, 0]);
      rows.push(`amount ${amount}: sound1 ${one.alias.toFixed(1)} dBFS, sound2 ${two.alias.toFixed(1)} dBFS (fundamental ${one.fundamental.toFixed(2)} / ${two.fundamental.toFixed(2)} dBFS)`);
      expect(two.alias, `amount ${amount}`).toBeLessThan(most[amount]!);
      expect(two.alias - one.alias, `amount ${amount}`).toBeLessThan(-40);
      // The tone itself is kept: the oversampler's filters are flat in level (within a decibel of sound1's).
      expect(Math.abs(two.fundamental - one.fundamental), `amount ${amount}`).toBeLessThan(1);
    }
    if (REPORT) console.log(`[sound2 drive, 15 kHz at −1 dBFS, 48 kHz]\n${rows.join('\n')}`);
  });

  it('SoftClip: the same tone, its aliases far under sound1\'s softClip', () => {
    const one = aliasOf(OP.softClip1, []);
    const two = aliasOf(OP.clipBlock, []);
    if (REPORT) console.log(`[sound2 softClip, 15 kHz at −1 dBFS] sound1 ${one.alias.toFixed(1)} dBFS, sound2 ${two.alias.toFixed(1)} dBFS`);
    expect(two.alias).toBeLessThan(-90);
    expect(two.alias - one.alias).toBeLessThan(-40);
  });

  it('the dry path is the input through the same filters: a quiet signal (where tanh is a straight line) comes out of both the same', () => {
    for (const rate of RATES) {
      k.again(rate); k.set(0, 0); k.input(IN.noise, 1e-4);
      const n = 20000;
      k.run(OP.clipBlock, n);
      const wet = k.out(n), dry = k.outR(n);
      let worst = 0;
      for (let i = 100; i < n; i++) worst = Math.max(worst, Math.abs(wet[i]! - dry[i]!));
      // tanh(x) − x ≈ x³/3: at 1e-4 under 1e-12 (and the filters' sum of a few, so 1e-11).
      expect(worst, `${rate}`).toBeLessThan(1e-11);
      if (REPORT && rate === 48000) console.log(`[sound2 SoftClip] dry against driven at 1e-4: ${worst.toExponential(2)}`);
      expect(rms(dry, 100)).toBeGreaterThan(1e-5);
    }
  });

  it('a full-scale sine stays at full scale through Drive at every amount (the filters ring a few per cent over on a naive square\'s edges)', () => {
    for (const amount of [0, 0.25, 0.5, 1]) {
      k.again(48000); k.set(amount, 0); k.input(IN.sine, 1, -1, 100);
      const s = k.run(OP.driveBlock, 48000);
      expect(s.bad).toBe(0);
      expect(s.peak, `${amount}`).toBeGreaterThan(0.99);
      expect(s.peak, `${amount}`).toBeLessThan(1.01);
    }
    // A naive (not band-limited) square's edges: the anti-aliasing filters ring over by about a third.
    k.again(48000); k.set(1, 0); k.input(IN.square, 1, -1, 100);
    k.run(OP.driveBlock, 48000);
    expect(Math.max(...k.out(48000).map(Math.abs))).toBeLessThan(1.4);
  });

  it('a bias leaves no DC: the asymmetric curve\'s offset is taken away by the DC blocker (and with no bias nothing is filtered)', () => {
    for (const rate of RATES) {
      k.again(rate); k.set(0.4, 0.6); k.input(IN.sine, 0.8, -1, 1000);
      const n = rate * 2;
      k.run(OP.driveBlock, n);
      const y = k.out(rate, n - rate);
      let mean = 0;
      for (const v of y) mean += v;
      mean /= rate;
      // What the curve itself leaves: the mean of tanh(g·x + b) − tanh(b) over one cycle, over tanh(g).
      const g = 1 + 0.4 * 0.4 * 40;
      let raw = 0;
      for (let i = 0; i < 1000; i++) { const x = 0.8 * Math.sin(2 * Math.PI * i / 1000); raw += Math.tanh(g * x + 0.6) - Math.tanh(0.6); }
      raw /= 1000 * Math.tanh(g);
      if (REPORT && rate === 48000) console.log(`[sound2 Drive bias 0.6] DC the curve leaves ${raw.toFixed(4)}, after the blocker ${mean.toExponential(2)}`);
      expect(Math.abs(raw)).toBeGreaterThan(0.05);
      expect(Math.abs(mean), `${rate}`).toBeLessThan(1e-4);
    }
  });

  it('DcBlock: DC is gone within its tail, 100 Hz passes within 0.05 dB, and its corner is at the rate-independent 7 Hz', () => {
    for (const rate of RATES) {
      k.again(rate); k.set(7); k.input(IN.dc, 1);
      const s = k.run(OP.dc, rate);
      const y = k.out(1, Math.round(s.aux * rate * 1.01))[0]!;
      expect(Math.abs(y), `${rate}`).toBeLessThan(1e-3);
      k.again(rate); k.set(7); k.input(IN.sine, 1, -1, 100);
      k.run(OP.dc, rate);
      expect(Math.abs(db(rms(k.out(rate / 2, rate / 2)) * Math.SQRT2)), `${rate}`).toBeLessThan(0.05);
      k.again(rate); k.set(7); k.input(IN.sine, 1, -1, 7);
      k.run(OP.dc, rate * 4);
      expect(db(rms(k.out(rate * 2, rate * 2)) * Math.SQRT2), `${rate}`).toBeCloseTo(-3.01, 1);
    }
  });

  it('lnCosh cannot overflow, and is the antiderivative of the tanh it is paired with', () => {
    const P = kit(48000).P;
    for (const x of [0, 1e-8, 0.5, 3, 20, 89, 710, 1e6, 1e300]) {
      const v = P.fLnCosh!(x);
      expect(Number.isFinite(v), `${x}`).toBe(true);
      expect(P.fLnCosh!(-x)).toBe(v);
      if (x < 300) expect(v).toBeCloseTo(Math.log(Math.cosh(x)), 9);
    }
    for (const x of [-4, -1, -0.1, 0.3, 2.5]) {
      const h = 1e-5;
      expect((P.fLnCosh!(x + h) - P.fLnCosh!(x - h)) / (2 * h)).toBeCloseTo(P.fTanhExact!(x), 8);
      expect(P.fTanhExact!(x)).toBeCloseTo(Math.tanh(x), 14);
    }
  });
});

// --- The delay lines ---------------------------------------------------------------------------------

describe('sound2: delay lines read by cubic Hermite interpolation', () => {
  it('at a fraction of 0.5: the straight line\'s loss is |cos(πf/fs)|, the cubic\'s |9/8·cos(πf/fs) − 1/8·cos(3πf/fs)|, each within 0.02 dB', () => {
    const rows: string[] = [];
    for (const rate of RATES) {
      const k = kit(rate);
      for (const hz of [1000, rate / 8, rate / 4, 0.375 * rate]) {
        const gain = (op: number) => {
          k.again(); k.set(10.5 / rate); k.input(IN.sine, 1, -1, hz);
          k.run(op, rate);
          return db(rms(k.out(rate / 2, rate / 2)) * Math.SQRT2);
        };
        const lin = gain(OP.delay1), cub = gain(OP.delay);
        const w = Math.PI * hz / rate;
        expect(lin, `sound1 ${rate} ${hz}`).toBeCloseTo(db(Math.cos(w)), 1);
        expect(Math.abs(lin - db(Math.cos(w))), `sound1 ${rate} ${hz}`).toBeLessThan(0.02);
        expect(Math.abs(cub - db(9 / 8 * Math.cos(w) - Math.cos(3 * w) / 8)), `sound2 ${rate} ${hz}`).toBeLessThan(0.02);
        if (rate === 48000) rows.push(`${hz} Hz: linear ${lin.toFixed(2)} dB, cubic ${cub.toFixed(2)} dB`);
      }
    }
    if (REPORT) console.log(`[sound2 delay at 10.5 frames, 48 kHz]\n${rows.join('\n')}`);
  });

  it('a whole number of frames is exact, and the read under 2 frames (its newer neighbour extrapolated) stays bounded', () => {
    const k = kit(48000);
    k.again(); k.set(7 / 48000); k.input(IN.noise, 1);
    k.run(OP.delay, 2000);
    const y = k.out(2000);
    k.again(); k.input(IN.noise, 1);
    k.run(70, 2000);
    const x = k.out(2000);
    let worst = 0;
    for (let i = 7; i < 2000; i++) worst = Math.max(worst, Math.abs(y[i]! - Math.fround(x[i - 7]!)));
    expect(worst).toBeLessThan(1e-12);
    k.again(); k.set(1.5 / 48000); k.input(IN.corners, 1);
    const s = k.run(OP.delay, 20000);
    expect(s.bad).toBe(0);
    expect(s.peak).toBeLessThanOrEqual(2);
  });

  it('every block built on a delay line (echo, ping-pong, reverb, chorus, flanger) stays bounded and ends at exactly 0 after a burst', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      for (const [op, settings, seconds] of [[OP.echo, [0.3, 0.5, 1], 30], [OP.pong, [0.2, 0.6], 30], [OP.reverb, [1.5, 0.3], 15], [OP.chorus, [2, 1], 2], [OP.flanger, [0.5, 1, 0.9], 3]] as const) {
        k.again(); k.set(...settings); k.input(IN.corners, 1, Math.round(0.5 * rate));
        const s = k.run(op, Math.round(seconds * rate));
        expect(s.bad, `${op} ${rate}`).toBe(0);
        expect(s.sub, `${op} ${rate}`).toBe(0);
        expect(s.peak, `${op} ${rate}`).toBeLessThan(20);
        expect(s.lastNonZero, `${op} ${rate}`).toBeLessThan(Math.round(seconds * rate) - 1);
      }
    }
  }, 60_000);
});

// --- The compressor ----------------------------------------------------------------------------------

/** The quadratic soft knee (the book's formula): the gain change in dB for a level `x` in dB. */
function kneeDb(x: number, t: number, r: number, w: number): number {
  if (x - t <= -w / 2) return 0;
  if (x - t >= w / 2) return (t + (x - t) / r) - x;
  return (1 / r - 1) * (x - t + w / 2) ** 2 / (2 * w);
}

describe('sound2: the compressor', () => {
  it('its static curve is within ±0.2 dB of the quadratic-knee formula from −60 to +18 dBFS (thresholds, ratios and knees)', () => {
    const k = kit(48000);
    let worst = 0;
    for (const [t, r, w] of [[-20, 4, 6], [-30, 2, 12], [-10, 10, 0], [-40, 1.5, 6], [0, 20, 3]] as const) {
      for (let x = -60; x <= 18; x += 0.5) {
        k.again(); k.P.setComp!(w, 0); k.set(t, r, 0.001, 0.05); k.input(IN.dc, 10 ** (x / 20));
        k.run(OP.comp, 9600);
        const g = k.out(1, 9599)[0]!;
        worst = Math.max(worst, Math.abs(db(g) - kneeDb(x, t, r, w)));
      }
    }
    if (REPORT) console.log(`[sound2 compressor] static curve: worst ${worst.toExponential(2)} dB from the formula`);
    expect(worst).toBeLessThan(0.2);
  });

  it('the knee is continuous in value and slope: no step in the curve at either edge', () => {
    const k = kit(48000);
    const curve: number[] = [];
    for (let x = -30; x <= -10; x += 0.05) {
      k.again(); k.P.setComp!(6, 0); k.set(-20, 4, 0.001, 0.05); k.input(IN.dc, 10 ** (x / 20));
      k.run(OP.comp, 4800);
      curve.push(db(k.out(1, 4799)[0]!) + x);
    }
    let worstJump = 0;
    for (let i = 2; i < curve.length; i++) worstJump = Math.max(worstJump, Math.abs(curve[i]! - 2 * curve[i - 1]! + curve[i - 2]!));
    // A hard knee's slope jumps by 0.75 at the threshold: its second difference there is 0.75 × 0.05.
    expect(worstJump).toBeLessThan(0.05 * 0.75 / 10);
  });

  it('the sidechain high-pass (90 Hz by default) keeps a bass note from pumping; off (0), the bass is compressed as anything else', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      const grOf = (hz: number, sc: number) => {
        k.again(); k.P.setComp!(6, sc); k.set(-20, 4, 0.002, 0.1); k.input(IN.sine, 1, -1, hz);
        k.run(OP.comp, rate);
        return db(Math.min(...k.out(rate / 2, rate / 2)));
      };
      expect(grOf(40, 0), `${rate}`).toBeLessThan(-12);
      expect(grOf(40, 90), `${rate}`).toBeGreaterThan(-7);
      expect(Math.abs(grOf(2000, 90) - grOf(2000, 0)), `${rate}`).toBeLessThan(0.1);
    }
  });

  it('attack and release are times to 63 % of a change, in dB', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      // From 0 to 20 dB over a −30 dB threshold at 4:1 with a hard knee: a change of −15 dB.
      k.again(); k.P.setComp!(0, 0); k.set(-30, 4, 0.02, 0.2); k.input(IN.dc, 10 ** (-10 / 20));
      k.run(OP.comp, rate);
      const g = k.out(rate);
      const at = g.findIndex(v => db(v) <= -15 * (1 - Math.exp(-1)));
      expect(Math.abs(at / rate - 0.02), `${rate}`).toBeLessThan(2 / rate);
      // Then silence: back up by 63 % of 15 dB in the release time.
      k.input(IN.dc, 1e-9);
      k.run(OP.comp, rate);
      const back = k.out(rate).findIndex(v => db(v) >= -15 * Math.exp(-1));
      expect(Math.abs(back / rate - 0.2), `${rate}`).toBeLessThan(2 / rate);
    }
  });

  it('stays bounded (0 to 1, a number) for any input and setting, and after a loud burst returns to exactly 1', () => {
    const k = kit(48000);
    k.again(); k.set([3, -200, 50], [3, 0, 100], [3, 0, 3], [3, 0, 6]); k.input(IN.corners, 1e6);
    const s = k.run(OP.comp, 100000);
    expect(s.bad).toBe(0);
    const g = k.out(100000);
    expect(Math.max(...g)).toBeLessThanOrEqual(1);
    expect(s.min).toBeGreaterThanOrEqual(0);
    k.again(); k.set(-30, 8, 0.001, 0.05); k.input(IN.corners, 4, 24000);
    k.run(OP.comp, 48000 * 3);
    expect(k.out(1, 48000 * 3 - 1)[0]).toBe(1);
  });
});

// --- The limiter -------------------------------------------------------------------------------------

describe('sound2: the limiter', () => {
  const transients: Array<[string, number, number, number]> = [
    ['an impulse at +12 dB', IN.impulse, 4, 0],
    ['noise at the corners, +12 dB', IN.corners, 4, 0],
    ['a square at +6 dB, 50 Hz', IN.square, 2, 50],
    ['a square at +20 dB, 3 kHz', IN.square, 10, 3000],
    ['a sine at +9 dB, 12 kHz', IN.sine, 2.8, 12000],
    ['white noise at +18 dB', IN.noise, 8, 0],
  ];

  it('with a lookahead: never above the ceiling on any transient, at every rate and ceiling (stereo linked)', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      for (const ceiling of [-0.1, -1, -6, -20]) {
        const c = 10 ** (ceiling / 20);
        for (const [name, kind, amp, hz] of transients) {
          k.again(); k.set(ceiling); k.input(kind, amp, -1, hz);
          const s = k.run(OP.look, rate);
          expect(s.bad).toBe(0);
          expect(s.peak, `${name} at ${ceiling} dB, ${rate}`).toBeLessThanOrEqual(c);
          // The other side (opposite sign) has the same gain.
          k.again(); k.set(ceiling); k.input(kind, amp, -1, hz);
          const w = k.run(OP.lookWide, rate);
          expect(w.peak).toBeLessThanOrEqual(c);
          expect(Array.from(k.outR(4000)).map(v => -v + 0)).toEqual(Array.from(k.out(4000)).map(v => v + 0));
        }
      }
    }
  });

  it('its latency is the lookahead in frames (3 ms), and the sound comes out exactly that late; made without one, 0', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      const n = Math.round(0.003 * rate);
      expect(k.P.lookLatency!()).toBe(n);
      expect(k.P.plainLatency!()).toBe(0);
      k.again(); k.set(0); k.input(IN.impulse, 0.5, 1);
      k.run(OP.look, 2000);
      const y = k.out(2000);
      expect(y.findIndex(v => v !== 0), `${rate}`).toBe(n);
      expect(y[n]).toBeCloseTo(0.5, 12);
      // A quiet sine comes through unchanged, `n` frames late.
      k.again(); k.set(0); k.input(IN.sine, 0.5, -1, 440);
      k.run(OP.look, 4000);
      const late = k.out(4000);
      k.again(); k.input(IN.sine, 0.5, -1, 440);
      k.run(70, 4000);
      const x = k.out(4000);
      let worst = 0;
      for (let i = n; i < 4000; i++) worst = Math.max(worst, Math.abs(late[i]! - x[i - n]!));
      expect(worst, `${rate}`).toBeLessThan(1e-12);
    }
  });

  it('the gain comes down smoothly over the lookahead before a peak, instead of in one step', () => {
    const k = kit(48000);
    const n = Math.round(0.003 * 48000);
    // A quiet sine, then 40 dB louder: the quiet sound still in the delay is turned down over its n frames.
    k.again(); k.set(-6); k.input(IN.sine, 0.05, -1, 200);
    k.run(OP.look, 4800);
    k.input(IN.sine, 5, -1, 200);
    k.run(OP.look, 4800);
    const out = k.out(n);
    const gains: Array<[number, number]> = [];
    for (let j = 0; j < n; j++) {
      const x = 0.05 * Math.sin(2 * Math.PI * 200 * (4800 - n + j) / 48000);
      if (Math.abs(x) > 0.01) gains.push([j, out[j]! / x]);
    }
    const least = Math.min(...gains.map(g => g[1]));
    expect(least).toBeLessThan(0.5);
    let biggest = 0;
    for (let i = 1; i < gains.length; i++) {
      const [j0, g0] = gains[i - 1]!, [j1, g1] = gains[i]!;
      expect(g1).toBeLessThanOrEqual(g0 + 1e-9);
      biggest = Math.max(biggest, (g0 - g1) / (j1 - j0));
    }
    // A mean over the lookahead: each step is about 1/(n + 1) of the whole fall (one step would be all of it).
    expect(biggest).toBeLessThan(3 * (1 - least) / (n + 1));
  });

  it('gain() (no lookahead, sound1\'s way): x·g never passes the ceiling, and it recovers smoothly', () => {
    for (const rate of RATES) {
      const k = kit(rate);
      for (const [name, kind, amp, hz] of transients) {
        k.again(); k.set(-1); k.input(kind, amp, -1, hz);
        const s = k.run(OP.limiter, rate);
        // (x·g can round one step past the ceiling: within 1e-12 of it.)
        expect(s.peakR, `${name} ${rate}`).toBeLessThanOrEqual(10 ** (-1 / 20) * (1 + 1e-12));
      }
    }
  });
});

// --- Every block after a 0 dBFS impulse ------------------------------------------------------------

describe.each(RATES)('sound2 at %i Hz: every block after a 0 dBFS impulse', rate => {
  it('no value that is not a number, no subnormal, and the blocks that feed back end at exactly 0', () => {
    const k = kit(rate);
    const cases: Array<[string, number, Setting[], number]> = [
      ['lowpass', OP.lowpass, [2000, 1], 4], ['highpass', OP.highpass, [200, 1], 4], ['bandpass', OP.bandpass, [800, 0.9], 4],
      ['notch', OP.notch, [800, 0.5], 4], ['onepole', OP.poleLow, [30], 4], ['delay', OP.delay, [0.2], 2],
      ['echo', OP.echo, [0.25, 0.5, 0.5], 30], ['pingpong', OP.pong, [0.25, 0.6], 30], ['reverb', OP.reverb, [1, 0.5], 15],
      ['chorus', OP.chorus, [1, 1], 2], ['flanger', OP.flanger, [0.5, 1, 0.9], 3], ['crusher', OP.crusher, [4, 8000], 1],
      ['compressor', OP.comp, [-30, 8, 0.001, 0.1], 2], ['limiter', OP.limiter, [-6], 2], ['lookahead limiter', OP.look, [-6], 2],
      ['Drive', OP.driveBlock, [1, 0.5], 2], ['SoftClip', OP.clipBlock, [], 2], ['DcBlock', OP.dc, [7], 3],
    ];
    for (const [name, op, settings, seconds] of cases) {
      k.again(); k.set(...settings); k.input(IN.impulse, 1, 1);
      const n = Math.round(seconds * rate);
      const s = k.run(op, n);
      expect(s.bad, name).toBe(0);
      expect(s.sub, name).toBe(0);
      if (op !== OP.comp && op !== OP.limiter) expect(s.lastNonZero, name).toBeLessThan(n - 1);
    }
  }, 60_000);
});
