// shared/estEd25519.mjs — 1.950.12: the one Ed25519 signature check of the registry and Community
// records (`shared/estRegistry.mjs`' `verifySigned`, `shared/estCommunity.mjs`' `verifyBytes`).
// Pure: no DOM, no Node API; WebCrypto only for SHA-512 and, for a small message, its own Ed25519.
//
// Why not WebCrypto's Ed25519 alone: WebKit's Linux ports (WPE and GTK: CI's WebKit, GNOME Web) freeze
// their whole web process in `crypto.subtle.verify({ name: 'Ed25519' })` once the message reaches
// 64 KiB, and the signed index is about 105 KB (1.895: 256 B to 32 KiB took 1–5 ms, 64 KiB froze the
// page and crashed it a minute later, in a Worker too; Apple's WebKit, Chromium, Firefox and Node are
// fine). A page cannot detect a hang that freezes it, and sniffing the browser is not allowed, so a
// message of `WEBCRYPTO_ED25519_MAX_BYTES` or more is checked here by RFC 8032 §5.1.7 directly: the
// message hashed by WebCrypto's SHA-512 (a hash, not the frozen Ed25519 path), the curve arithmetic in
// BigInt. A smaller message keeps WebCrypto's Ed25519.
//
// The check is strict and cofactorless, as OpenSSL's (Node's) and the reference implementation's: a
// signature whose S is not below the group order L is refused, a public key that is not a canonical
// point encoding is refused, and [S]B − [k]A must encode to exactly the signature's R bytes. Nothing
// here signs or holds a secret, so nothing needs constant time. Held by `shared/estEd25519.test.mjs`
// (RFC 8032's vectors, random keys and messages against Node's own Ed25519 both ways, every malformed
// input, and the committed signed index itself).

/** The largest message checked by WebCrypto's own Ed25519 (below WebKit Linux's 64 KiB freeze, with room). */
export const WEBCRYPTO_ED25519_MAX_BYTES = 16 * 1024;

const P = 2n ** 255n - 19n;
const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const D2 = (2n * D) % P;
const SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const BX = 15112221349535400772501151409588531511454012693041857206046113283949847762202n;
const BY = 46316835694926478169428394003475163141307993866256225615783033603165251855960n;

/** @param {bigint} a */
const mod = (a) => { const r = a % P; return r < 0n ? r + P : r; };
/** @param {bigint} b @param {bigint} e @param {bigint} m */
function pow(b, e, m) {
  let r = 1n;
  b %= m;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
}
/** Little-endian bytes as an integer. @param {Uint8Array} b */
function leInt(b) {
  let n = 0n;
  for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(/** @type {number} */ (b[i]));
  return n;
}

/** @typedef {[bigint, bigint, bigint, bigint]} Point extended coordinates (X, Y, Z, T), x = X/Z, y = Y/Z, xy = T/Z */
/** @type {Point} */
const ZERO = [0n, 1n, 1n, 0n];
/** @type {Point} */
const BASE = [BX, BY, 1n, mod(BX * BY)];

/** RFC 8032 §5.1.4's addition on a = −1 (complete: doubles too). @param {Point} p @param {Point} q @returns {Point} */
function add(p, q) {
  const [x1, y1, z1, t1] = p;
  const [x2, y2, z2, t2] = q;
  const a = mod((y1 - x1) * (y2 - x2));
  const b = mod((y1 + x1) * (y2 + x2));
  const c = mod(t1 * D2 * t2);
  const d = mod(z1 * 2n * z2);
  const e = b - a, f = d - c, g = d + c, h = b + a;
  return [mod(e * f), mod(g * h), mod(f * g), mod(e * h)];
}
/** [n]p, double and add (public inputs only). @param {Point} p @param {bigint} n @returns {Point} */
function mul(p, n) {
  /** @type {Point} */
  let r = ZERO;
  /** @type {Point} */
  let q = p;
  while (n > 0n) {
    if (n & 1n) r = add(r, q);
    q = add(q, q);
    n >>= 1n;
  }
  return r;
}
/** RFC 8032 §5.1.2's encoding. @param {Point} p */
function encode(p) {
  const zi = pow(p[2], P - 2n, P);
  const x = mod(p[0] * zi);
  let y = mod(p[1] * zi);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) { out[i] = Number(y & 0xffn); y >>= 8n; }
  if (x & 1n) out[31] = /** @type {number} */ (out[31]) | 0x80;
  return out;
}
/** RFC 8032 §5.1.3's decoding, or null for a non-canonical or off-curve encoding. @param {Uint8Array} b @returns {Point | null} */
function decode(b) {
  if (b.length !== 32) return null;
  const top = /** @type {number} */ (b[31]);
  const sign = top >> 7;
  const yb = b.slice();
  yb[31] = top & 0x7f;
  const y = leInt(yb);
  if (y >= P) return null;
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(D * y2 + 1n);
  const v3 = mod(v * v * v);
  let x = mod(u * v3 * pow(mod(u * v3 * v3 * v), (P - 5n) / 8n, P));
  const vx2 = mod(v * x * x);
  if (vx2 === u) { /* x is a root */ } else if (vx2 === mod(-u)) x = mod(x * SQRT_M1);
  else return null;
  if (x === 0n && sign === 1) return null;
  if (Number(x & 1n) !== sign) x = P - x;
  return [x, y, 1n, mod(x * y)];
}

/**
 * Bytes as this realm's Uint8Array, or null. Realm-blind: a view made in another realm (jsdom's
 * TextEncoder, a frame) is not `instanceof` this realm's Uint8Array, so it is read by its shape.
 * @param {unknown} b @returns {Uint8Array | null}
 */
function bytesOf(b) {
  if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  if (Object.prototype.toString.call(b) === '[object ArrayBuffer]') return new Uint8Array(/** @type {ArrayBuffer} */ (b));
  return null;
}

/** @param {Uint8Array} a @param {Uint8Array} b */
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** @returns {SubtleCrypto} */
function subtle() {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('this browser cannot check signatures (no WebCrypto)');
  return s;
}

/**
 * RFC 8032 §5.1.7 without WebCrypto's Ed25519: whether `sig` (64 bytes) is `pub`'s (32 bytes)
 * signature of `msg`. False for any malformed input. Exported for the tests; callers use `verifyEd25519`.
 * @param {any} pub @param {any} sig @param {any} msg
 */
export async function verifyEd25519Here(pub, sig, msg) {
  pub = bytesOf(pub); sig = bytesOf(sig); msg = bytesOf(msg);
  if (!pub || pub.length !== 32 || !sig || sig.length !== 64 || !msg) return false;
  const a = decode(pub);
  if (!a) return false;
  const rBytes = sig.subarray(0, 32);
  const s = leInt(sig.subarray(32, 64));
  if (s >= L) return false;
  const input = new Uint8Array(64 + msg.length);
  input.set(rBytes, 0);
  input.set(pub, 32);
  input.set(msg, 64);
  const k = leInt(new Uint8Array(await subtle().digest('SHA-512', input))) % L;
  /** @type {Point} */
  const minusA = [mod(-a[0]), a[1], a[2], mod(-a[3])];
  return sameBytes(encode(add(mul(BASE, s), mul(minusA, k))), rBytes);
}

/**
 * Whether `sig` is `pub`'s Ed25519 signature of `msg`: WebCrypto's own Ed25519 below
 * `WEBCRYPTO_ED25519_MAX_BYTES`, RFC 8032 here from there (WebKit Linux's freeze, above). False for
 * malformed input; throws only when a small message meets a runtime without Ed25519 (the callers say so).
 * @param {any} pub @param {any} sig @param {any} msg
 */
export async function verifyEd25519(pub, sig, msg) {
  pub = bytesOf(pub); sig = bytesOf(sig); msg = bytesOf(msg);
  if (!pub || pub.length !== 32 || !sig || sig.length !== 64 || !msg) return false;
  if (msg.length >= WEBCRYPTO_ED25519_MAX_BYTES) return verifyEd25519Here(pub, sig, msg);
  const key = await subtle().importKey('raw', /** @type {any} */ (pub), { name: 'Ed25519' }, false, ['verify']);
  return subtle().verify({ name: 'Ed25519' }, key, /** @type {any} */ (sig), /** @type {any} */ (msg));
}
