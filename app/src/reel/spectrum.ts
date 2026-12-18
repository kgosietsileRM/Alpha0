// The analyzer is downstream of the wet/dry crossfade. Pack L and R in the
// real and imaginary channels of one FFT and add their powers, not the
// samples. This keeps side information visible even on antiphase material.
const N = 1024;
const cos = Float32Array.from({ length: N }, (_, i) => Math.cos((i * Math.PI * 2) / N));
const sin = Float32Array.from({ length: N }, (_, i) => -Math.sin((i * Math.PI * 2) / N));
const rev = Uint16Array.from({ length: N }, (_, i) => {
  let r = 0;
  for (let b = 1; b < N; b *= 2) {
    r = r * 2 + (i & 1);
    i >>= 1;
  }
  return r;
});
export class Analyzer {
  private L = new Float32Array(N);
  private R = new Float32Array(N);
  private real = new Float32Array(N);
  private imag = new Float32Array(N);
  private i = 0;
  push(samples: Float32Array[], count: number, sr: number) {
    const { L, R, real, imag } = this;
    for (let j = Math.max(0, count - N); j < count; j++) {
      L[this.i] = samples[0][j];
      R[this.i] = samples[1][j];
      this.i = (this.i + 1) & (N - 1);
    }
    for (let j = 0; j < N; j++) {
      const p = (this.i + j) & (N - 1),
        w = 0.5 - 0.5 * cos[j];
      real[rev[j]] = w * L[p];
      imag[rev[j]] = w * R[p];
    }
    for (let k = 1; k < N; k *= 2) {
      const step = N / (2 * k);
      for (let j = 0; j < N; j += 2 * k)
        for (let a = 0; a < k; a++) {
          const p = j + a,
            q = p + k,
            t = a * step,
            c = cos[t],
            s = sin[t];
          const x = real[q] * c - imag[q] * s,
            y = real[q] * s + imag[q] * c;
          real[q] = real[p] - x;
          imag[q] = imag[p] - y;
          real[p] += x;
          imag[p] += y;
        }
    }
    const bins = new Uint8Array(64);
    // 20 Hz to 16 kHz, 72 dB from floor to full scale.
    for (let j = 1; j < N / 2; j++) {
      const t = Math.floor((Math.log((j * sr) / N / 20) * 64) / Math.log(800));
      if (t < 0 || t >= 64) continue;
      const power = ((real[j] ** 2 + imag[j] ** 2 + real[N - j] ** 2 + imag[N - j] ** 2) * 4) / (N * N);
      const n = Math.min(255, Math.round((1 + (10 * Math.log10(power)) / 72) * 255));
      if (n > bins[t]) bins[t] = n;
    }
    return bins;
  }
}
