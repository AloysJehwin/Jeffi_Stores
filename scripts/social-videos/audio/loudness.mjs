// Even loudness across the library: ITU-R BS.1770-4 integrated loudness, a 4x true-peak estimate and a
// look-ahead limiter, so every video lands on the platforms' -14 LUFS with peaks under the ceiling.
const SR = 48000

// K-weighting at 48 kHz (BS.1770-4): high shelf, then the RLB high-pass.
const K = [
  { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [-1.69065929318241, 0.73248077421585] },
  { b: [1, -2, 1], a: [-1.99004745483398, 0.99007225036621] },
]

function kweight(x) {
  let y = x
  for (const { b, a } of K) {
    const out = new Float64Array(y.length)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < y.length; i++) {
      const v = y[i]
      const o = b[0] * v + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2
      x2 = x1; x1 = v; y2 = y1; y1 = o
      out[i] = o
    }
    y = out
  }
  return y
}

// Gated integrated loudness in LUFS: 400 ms blocks every 100 ms, -70 LUFS absolute and -10 LU relative gates.
export function lufs(L, R) {
  const kl = kweight(L), kr = kweight(R)
  const P = new Float64Array(kl.length + 1)
  for (let i = 0; i < kl.length; i++) P[i + 1] = P[i] + kl[i] * kl[i] + kr[i] * kr[i]
  const block = 0.4 * SR, hop = 0.1 * SR
  const z = []
  for (let s = 0; s + block <= kl.length; s += hop) z.push((P[s + block] - P[s]) / block)
  const ld = m => -0.691 + 10 * Math.log10(m)
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length
  const abs = z.filter(m => m > 0 && ld(m) > -70)
  if (!abs.length) return -Infinity
  const rel = ld(mean(abs)) - 10
  return ld(mean(abs.filter(m => ld(m) > rel)))
}

// 4x interpolation: 12 taps per phase of a Hann-windowed sinc, each phase normalised to unity gain.
const UP = 4, TAPS = 12, HALF = TAPS / 2
const PHASES = Array.from({ length: UP - 1 }, (_, q) => {
  const p = (q + 1) / UP
  const h = Array.from({ length: TAPS }, (_, k) => {
    const d = p - (k - HALF + 1)
    const sinc = Math.sin(Math.PI * d) / (Math.PI * d)
    return sinc * 0.5 * (1 + Math.cos((Math.PI * d) / HALF))
  })
  const sum = h.reduce((a, b) => a + b, 0)
  return h.map(v => v / sum)
})

// Per-sample true peak: the sample itself and the three interpolated points after it, both channels.
function peaks(L, R) {
  const n = L.length
  const out = new Float32Array(n)
  for (const x of [L, R]) {
    for (let i = 0; i < n; i++) {
      let m = Math.abs(x[i])
      for (const h of PHASES) {
        let v = 0
        for (let k = 0; k < TAPS; k++) {
          const j = i + k - HALF + 1
          if (j >= 0 && j < n) v += h[k] * x[j]
        }
        if (Math.abs(v) > m) m = Math.abs(v)
      }
      if (m > out[i]) out[i] = m
    }
  }
  return out
}

export function truePeak(L, R) {
  let m = 0
  for (const v of peaks(L, R)) if (v > m) m = v
  return m > 0 ? 20 * Math.log10(m) : -Infinity
}

// Look-ahead limiter: ramps the gain down over 2 ms before each over, then releases over ~50 ms.
function limit(L, R, ceil) {
  const n = L.length, A = Math.round(0.002 * SR)
  const pk = peaks(L, R)
  const g = new Float32Array(n).fill(1)
  for (let i = 0; i < n; i++) {
    if (pk[i] <= ceil) continue
    const req = ceil / pk[i]
    for (let j = Math.max(0, i - A); j <= i; j++) {
      const v = 1 - ((1 - req) * (j - (i - A))) / A
      if (v < g[j]) g[j] = v
    }
  }
  const rel = Math.exp(-1 / (0.05 * SR))
  for (let i = 1; i < n; i++) {
    const r = 1 - (1 - g[i - 1]) * rel
    if (g[i] > r) g[i] = r
  }
  for (let i = 0; i < n; i++) { L[i] *= g[i]; R[i] *= g[i] }
}

// Gain to the target, limit to the ceiling, then correct the gain for what the limiter took off.
// The ceiling sits 1.5 dB under the -1 dBTP spec: AAC at 192k overshot a -1.5 dBTP master by up to 0.8 dB.
export function master(L, R, { target = -14, ceiling = -2.5 } = {}) {
  const c = 10 ** (ceiling / 20)
  let gain = 10 ** ((target - lufs(L, R)) / 20)
  let oL, oR, I
  for (let k = 0; k < 4; k++) {
    oL = L.map(v => v * gain)
    oR = R.map(v => v * gain)
    limit(oL, oR, c)
    I = lufs(oL, oR)
    if (Math.abs(target - I) < 0.1) break
    gain *= 10 ** ((target - I) / 20)
  }
  // The gain is smooth, so a residual over is tiny: trim it rather than limit again.
  const tp = truePeak(oL, oR)
  if (tp > ceiling) {
    const t = 10 ** ((ceiling - tp) / 20)
    for (let i = 0; i < oL.length; i++) { oL[i] *= t; oR[i] *= t }
  }
  return { L: oL, R: oR, lufs: +lufs(oL, oR).toFixed(1), truePeak: +truePeak(oL, oR).toFixed(1) }
}
