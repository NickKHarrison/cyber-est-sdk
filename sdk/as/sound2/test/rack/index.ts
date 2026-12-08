// sound2's own example (not served): an effect on every block sound2 adds or changes, for
// sdk/tests/sound2.examples.test.ts (block-size invariance, the latency it reports, silence after an
// impulse, the freeze). Drive with a bias (and so its DC blocker), a soft clip, a compressor with its
// knee and sidechain high-pass, a chorus, an echo and a reverb (their delay lines read cubically), and
// a limiter with a 3 ms lookahead last.
import { Chorus, Compressor, Descriptor, Drive, Echo, Effect, Limiter, Param, Reverb, SoftClip, alloc, dbToGain, isReady, mix, param, start } from "sound2";

export { clap_entry, free } from "sound2";
export function malloc(size: usize): usize {
  if (!isReady()) start(new Descriptor("com.example.sound2-rack", "Sound2 Rack", "Me", "1.0.0"), parameters(), new Rack());
  return alloc(size);
}

const DRIVE: u32 = 0;
const BIAS: u32 = 1;
const SQUEEZE: u32 = 2;
const SPACE: u32 = 3;
const OUT: u32 = 4;

function parameters(): Param[] {
  return [
    new Param(DRIVE, "Drive").range(0, 1).default(0.4),
    new Param(BIAS, "Bias").range(-1, 1).default(0.3),
    new Param(SQUEEZE, "Squeeze").range(-40, 0).default(-18).unit("dB"),
    new Param(SPACE, "Space").range(0, 1).default(0.3),
    new Param(OUT, "Output").range(-12, 12).default(6).unit("dB"),
  ];
}

class Rack extends Effect {
  dl: Drive = new Drive();
  dr: Drive = new Drive();
  cl: SoftClip = new SoftClip();
  cr: SoftClip = new SoftClip();
  comp: Compressor = new Compressor();
  chorus: Chorus = new Chorus();
  el: Echo = new Echo(1.0);
  er: Echo = new Echo(1.0);
  verb: Reverb = new Reverb();
  lim: Limiter = new Limiter(0.003);

  tick(): void {
    let l = this.dl.process(this.l, param(DRIVE), param(BIAS));
    let r = this.dr.process(this.r, param(DRIVE), param(BIAS));
    l = mix(this.dl.dry, l, 0.8);
    r = mix(this.dr.dry, r, 0.8);
    const g = this.comp.gain(l, r, param(SQUEEZE), 4.0);
    l *= g; r *= g;
    this.chorus.process(l, r, 0.7, 0.6);
    l += 0.5 * this.chorus.l; r += 0.5 * this.chorus.r;
    l += param(SPACE) * this.el.process(l, 0.23, 0.5, 0.7);
    r += param(SPACE) * this.er.process(r, 0.31, 0.5, 0.7);
    this.verb.process(l, r, 1.5, 0.4);
    l += param(SPACE) * this.verb.l; r += param(SPACE) * this.verb.r;
    const out = dbToGain(param(OUT));
    l = this.cl.process(l * out);
    r = this.cr.process(r * out);
    this.lim.process(l, r, -1.0);
    this.l = this.lim.l;
    this.r = this.lim.r;
  }
}

function abort(message: usize, file: usize, line: u32, column: u32): void { unreachable(); }
