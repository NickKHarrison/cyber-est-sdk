/**
 * 1.1018: `compareGolden` (what `est test` holds a render to): a sample that is not a number on one side
 * is never hidden by the samples after it.
 */
import { describe, expect, it } from 'vitest';
import { compareGolden } from '../testing/golden';

describe('compareGolden', () => {
  it('a NaN in the render against a clean golden is a failure, wherever it falls', () => {
    const golden = new Float32Array([0, 0.5, -0.25, 0.1, 0]);
    const out = Float32Array.from(golden);
    out[1] = NaN;
    const c = compareGolden(out, golden);
    // Before: maxDiff 0 (the NaN replaced by the next sample's 0), so `est test` passed.
    expect(c.maxDiff).toBe(Infinity);
    expect(c.at).toBe(1);
    expect(c.maxDiff <= 1e-6).toBe(false);
    // The other way round (the golden has the NaN) too.
    expect(compareGolden(golden, out).maxDiff).toBe(Infinity);
  });

  it('an infinity on one side is a failure; the same value on both sides (NaN or infinity) is not a difference', () => {
    const a = new Float32Array([0, Infinity, 0]);
    expect(compareGolden(a, new Float32Array([0, 0, 0])).maxDiff).toBe(Infinity);
    expect(compareGolden(a, Float32Array.from(a)).maxDiff).toBe(0);
    const n = new Float32Array([NaN, 0.2]);
    expect(compareGolden(n, Float32Array.from(n))).toEqual({ maxDiff: 0, at: -1 });
  });

  it('finite renders: the largest difference and where, as before; a length mismatch Infinity at -1', () => {
    expect(compareGolden(new Float32Array([0, 0.5, 0.1]), new Float32Array([0, 0.25, 0.2]))).toEqual({ maxDiff: 0.25, at: 1 });
    expect(compareGolden(new Float32Array([0, 0]), new Float32Array([0, 0]))).toEqual({ maxDiff: 0, at: -1 });
    expect(compareGolden(new Float32Array(2), new Float32Array(3))).toEqual({ maxDiff: Infinity, at: -1 });
  });
});
