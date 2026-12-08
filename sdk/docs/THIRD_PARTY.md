# Third-party material

## DSP for Vibecoders

Parts of the kit follow the methods and formulas of the book "DSP for Vibecoders" (the code is our own; where a formula or a kernel's shape follows the book, its file names it):

- `sdk/as/sound2/` (1.1002.0): first-order antiderivative anti-aliasing with the overflow-proof ln cosh, the half-band polyphase all-pass oversampler, the DC blocker's coefficient, the cubic Hermite delay read, the quadratic soft knee and the dB-domain ballistics, the lookahead limiter's sliding-window peak.
- `est-plugins/catalogue-src/tools/dsp/shaper.ts` (1.1008.0): the catalogue toolkit's anti-aliased shaper, sound2's oversampler and first-order antiderivative anti-aliasing on the catalogue's curves (GRITMINER 1.0.4 uses it).
- `src/audio/est/review/addChecks.ts`, `signalMeasures.ts` (1.1007.0): the add-time checks EST-C041 to EST-C045 follow the book's "hard-to-game" tests (chapter 11, appendix A.2): the single-tone aliasing test at 15 kHz and its −70 dBFS line, the click detector on a parameter sweep, the transfer-curve sweep from −60 to +18 dBFS, unity at a neutral setting.
- `sdk/docs/SOUND_QUALITY.md` (1.1005.0): the guide to how a plugin's sound goes wrong, adapted in our own words from the book's chapters on signal flow, nonlinearities, filters, delays, dynamics, oscillators, testing, listening and workflow.
- The make-a-plugin prompt's sound rules (`sdk/docs/for-agents.md`' `prompt-rules`, 1.1005.0): the signal flow first, saturation only through anti-aliased blocks, times and frequencies never in samples, unity at neutral settings, and never claiming a plugin was tested, condensed from the book's rules.

```
MIT License

Copyright (c) 2026 georgi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
