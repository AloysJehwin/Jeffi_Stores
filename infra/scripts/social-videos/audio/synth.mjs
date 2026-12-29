// Original music and sound effects, synthesized from a seed: no samples, no third-party audio.
// A short loop-based bed (pad, plucked arpeggio, soft drums, sub bass) plus one effect per stage cue.
import { master } from './loudness.mjs'

const SR = 48000

export const MUSIC = {
  source: 'Original, synthesized by infra/scripts/social-videos/audio/synth.mjs from a per-video seed (no samples, no third-party audio)',
  licence: 'Owned by Jeffi Stores; free for commercial use on any platform',
}

function rng(seed) {
  let h = 2166136261
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const midi = n => 440 * 2 ** ((n - 69) / 12)
const PROGS = [
  [[0, 'M'], [7, 'M'], [9, 'm'], [5, 'M']],
  [[9, 'm'], [5, 'M'], [0, 'M'], [7, 'M']],
  [[0, 'M'], [4, 'm'], [5, 'M'], [7, 'M']],
  [[2, 'm'], [7, 'M'], [0, 'M'], [9, 'm']],
  [[0, 'M'], [5, 'M'], [9, 'm'], [7, 'M']],
]
const QUAL = { M: [0, 4, 7, 11, 14], m: [0, 3, 7, 10, 14] }
const PATTERNS = [[0, 2, 1, 3, 2, 1, 4, 2], [0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 4, 2, 1, 3, 2, 3], [4, 2, 3, 1, 2, 0, 1, 2]]

export function synth({ seed, duration, cues = [], music = true }) {
  const N = Math.ceil(duration * SR)
  const L = new Float32Array(N), R = new Float32Array(N)
  const pl = new Float32Array(N), pr = new Float32Array(N)
  const rand = rng(seed)

  if (music) {
    const bpm = 100 + Math.floor(rand() * 18)
    const beat = 60 / bpm, bar = beat * 4
    const key = 48 + [2, 3, 5, 7, 8, 10][Math.floor(rand() * 6)]
    const prog = PROGS[Math.floor(rand() * PROGS.length)]
    const pat = PATTERNS[Math.floor(rand() * PATTERNS.length)]
    const bars = Math.ceil(duration / bar) + 1
    const drumsFrom = bar * Math.max(1, Math.round(2.0 / bar))
    for (let b = 0; b < bars; b++) {
      const [deg, q] = prog[b % prog.length]
      const root = key + deg
      const t0 = b * bar
      // Pad: detuned triangles through a one-pole low-pass, slow attack.
      for (const [k, iv] of QUAL[q].slice(0, 4).entries()) {
        const f = midi(root + 12 + iv)
        pad(L, R, t0, bar + 0.4, f, 0.035, k % 2 ? 0.35 : -0.35)
      }
      // Sub bass on 1, the and of 2, and 3 once the drums are in.
      if (t0 >= drumsFrom - 0.01) for (const o of [0, 1.5, 2]) sine(L, R, t0 + o * beat, beat * (o === 1.5 ? 0.5 : 0.9), midi(root - 12), 0.16)
      // Plucked arpeggio in eighths.
      for (let e = 0; e < 8; e++) {
        const tones = QUAL[q]
        const n = root + 24 + tones[pat[e] % tones.length]
        const amp = (e % 2 ? 0.05 : 0.075) * (t0 < drumsFrom ? 0.8 : 1)
        pluck(pl, pr, t0 + e * beat / 2, midi(n), beat * 1.6, amp, (e % 2 ? 0.3 : -0.3), rand)
      }
      if (t0 >= drumsFrom - 0.01) {
        for (let k = 0; k < 4; k++) {
          const t = t0 + k * beat
          if (k % 2 === 0) kick(L, R, t, 0.32)
          else clap(L, R, t, 0.05, rand)
          hat(L, R, t + beat / 2, 0.035, rand)
        }
      }
    }
    echo(pl, pr, 0.3, 0.28)
    for (let i = 0; i < N; i++) { L[i] += pl[i]; R[i] += pr[i] }
    for (let i = 0; i < N; i++) { L[i] *= 0.8; R[i] *= 0.8 }
  }

  for (const c of cues) sfx(c, L, R, rand)

  // Fades and a soft clip, then loudness to -14 LUFS with true peaks under -1 dBTP.
  const fin = 0.12 * SR, fout = 1.0 * SR
  for (let i = 0; i < N; i++) {
    let g = 1
    if (i < fin) g = i / fin
    if (i > N - fout) g = Math.max(0, (N - i) / fout) ** 1.5
    L[i] = Math.tanh(L[i] * g * 1.3)
    R[i] = Math.tanh(R[i] * g * 1.3)
  }
  const m = master(L, R)
  return { wav: wav(m.L, m.R, 1), lufs: m.lufs, truePeak: m.truePeak }
}

function pad(L, R, t, dur, f, amp, pan) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  const att = 0.35 * SR, rel = 0.5 * SR
  let p1 = 0, p2 = 0, y = 0
  const d1 = f * 1.0035 / SR, d2 = f * 0.9965 / SR, a = 0.06
  for (let i = 0; i < n && s + i < L.length; i++) {
    p1 = (p1 + d1) % 1; p2 = (p2 + d2) % 1
    const x = (4 * Math.abs(p1 - 0.5) - 1) + (4 * Math.abs(p2 - 0.5) - 1)
    y += a * (x - y)
    const env = Math.min(1, i / att, (n - i) / rel)
    const v = y * amp * env
    L[s + i] += v * (1 - pan * 0.5); R[s + i] += v * (1 + pan * 0.5)
  }
}

function sine(L, R, t, dur, f, amp) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  for (let i = 0; i < n && s + i < L.length; i++) {
    const env = Math.min(1, i / 400) * Math.exp(-i / (n * 0.7))
    const v = Math.sin(2 * Math.PI * f * i / SR) * amp * env
    L[s + i] += v; R[s + i] += v
  }
}

function pluck(L, R, t, f, dur, amp, pan, rand) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  const P = Math.max(2, Math.round(SR / f))
  const line = new Float32Array(P)
  let lp = 0
  for (let i = 0; i < P; i++) { lp += 0.5 * ((rand() * 2 - 1) - lp); line[i] = lp }
  let idx = 0
  for (let i = 0; i < n && s + i < L.length; i++) {
    const nx = (idx + 1) % P
    const out = 0.5 * (line[idx] + line[nx]) * 0.995
    line[idx] = out
    idx = nx
    const v = out * amp * Math.min(1, i / 120)
    L[s + i] += v * (1 - pan); R[s + i] += v * (1 + pan)
  }
}

function kick(L, R, t, amp) {
  const s = Math.floor(t * SR), n = Math.floor(0.38 * SR)
  let ph = 0
  for (let i = 0; i < n && s + i < L.length; i++) {
    const tt = i / SR
    ph += 2 * Math.PI * (48 + 110 * Math.exp(-tt * 28)) / SR
    const v = Math.sin(ph) * Math.exp(-tt * 9) * amp
    L[s + i] += v; R[s + i] += v
  }
}

function noise(L, R, t, dur, amp, rand, { hp = 0, lp = 1, decay = 30, pan = 0 } = {}) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  let y = 0, prev = 0
  for (let i = 0; i < n && s + i < L.length; i++) {
    const x = rand() * 2 - 1
    y += lp * (x - y)
    const h = hp ? y - prev : y
    prev = y
    const v = h * amp * Math.exp(-(i / SR) * decay) * Math.min(1, i / 60)
    L[s + i] += v * (1 - pan); R[s + i] += v * (1 + pan)
  }
}
const hat = (L, R, t, amp, rand) => noise(L, R, t, 0.05, amp, rand, { hp: 1, lp: 0.9, decay: 70, pan: 0.2 })
const clap = (L, R, t, amp, rand) => noise(L, R, t, 0.12, amp, rand, { lp: 0.35, decay: 30, pan: -0.1 })

function echo(L, R, time, fb) {
  const d = Math.floor(time * SR)
  for (let i = d; i < L.length; i++) { L[i] += R[i - d] * fb; R[i] += L[i - d] * fb * 0.9 }
}

function tone(L, R, t, dur, f0, f1, amp, { decay = 12, pan = 0, shape = 'sine', attack = 80 } = {}) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  let ph = 0
  for (let i = 0; i < n && s + i < L.length; i++) {
    const k = i / n
    ph += 2 * Math.PI * (f0 + (f1 - f0) * k) / SR
    const w = shape === 'square' ? Math.sign(Math.sin(ph)) * 0.5 : Math.sin(ph)
    const v = w * amp * Math.exp(-(i / SR) * decay) * Math.min(1, i / attack)
    L[s + i] += v * (1 - pan); R[s + i] += v * (1 + pan)
  }
}

function bell(L, R, t, f, amp) {
  ;[[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]].forEach(([m, a]) => tone(L, R, t, 1.6, f * m, f * m, amp * a, { decay: 3 + m }))
}

function sweep(L, R, t, dur, f0, f1, amp, rand) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR)
  let lo = 0, bp = 0
  for (let i = 0; i < n && s + i < L.length; i++) {
    const k = i / n
    const fc = f0 * (f1 / f0) ** k
    const a = Math.min(0.99, 2 * Math.PI * fc / SR)
    const x = rand() * 2 - 1
    lo += a * (x - lo)
    bp += a * (lo - bp)
    const env = Math.sin(Math.PI * k) ** 1.5
    const v = (lo - bp) * amp * env * 3
    const pan = -0.6 + 1.2 * k
    L[s + i] += v * (1 - pan); R[s + i] += v * (1 + pan)
  }
}

function sfx(c, L, R, rand) {
  const t = c.t, g = c.gain ?? 1
  switch (c.kind) {
    case 'whoosh': return sweep(L, R, t - 0.15, 0.55, 300, 3200, 0.32 * g, rand)
    case 'swipe': case 'zoom': case 'flip': return sweep(L, R, t - 0.05, 0.3, 700, 4200, 0.22 * g, rand)
    case 'riser': sweep(L, R, t, 0.75, 200, 5000, 0.18 * g, rand); return tone(L, R, t, 0.75, 220, 880, 0.05 * g, { decay: 0 })
    case 'pop': return tone(L, R, t, 0.09, 520, 900, 0.28 * g, { decay: 30 })
    // A 1.7 ms attack made AAC overshoot the peak ceiling by 4 dB; 3.3 ms keeps it under.
    case 'tick': return tone(L, R, t, 0.03, 2200, 1800, 0.16 * g, { decay: 90, attack: 160 })
    case 'tap': tone(L, R, t, 0.05, 220, 140, 0.3 * g, { decay: 40 }); return noise(L, R, t, 0.02, 0.08 * g, rand, { hp: 1, decay: 120 })
    case 'ding': return bell(L, R, t, 1318.5, 0.16 * g)
    case 'success': bell(L, R, t, 1046.5, 0.13 * g); return bell(L, R, t + 0.12, 1318.5, 0.13 * g)
    case 'stamp': case 'slam': tone(L, R, t, 0.22, 110, 60, 0.5 * g, { decay: 16 }); return noise(L, R, t, 0.12, 0.18 * g, rand, { lp: 0.4, decay: 35 })
    case 'scratch': case 'scribble': for (let k = 0; k < 4; k++) noise(L, R, t + k * 0.09, 0.07, 0.07 * g, rand, { hp: 1, lp: 0.5, decay: 20 }); return
    case 'type': { const n = Math.max(3, Math.round(g * 18)); for (let k = 0; k < n; k++) tone(L, R, t + k * 0.055, 0.02, 3000, 2600, 0.07, { decay: 120 }); return }
    case 'count': { const n = Math.max(6, Math.round(g * 14)); for (let k = 0; k < n; k++) tone(L, R, t + g * (1 - (1 - k / n) ** 2), 0.02, 2600, 2400, 0.06, { decay: 120 }); return }
    case 'shimmer': case 'swell': for (let k = 0; k < 10; k++) tone(L, R, t + rand() * 0.7, 0.5, 2000 + rand() * 3000, 2000 + rand() * 3000, 0.025 * g, { decay: 8, pan: rand() - 0.5 }); return
    case 'paper': return sweep(L, R, t, 0.35, 200, 1200, 0.16 * g, rand)
    case 'print': for (let k = 0; k < 8; k++) tone(L, R, t + k * 0.05, 0.03, 900, 900, 0.05 * g, { decay: 60, shape: 'square' }); return
    case 'notify': tone(L, R, t, 0.1, 880, 880, 0.14 * g, { decay: 18 }); return tone(L, R, t + 0.11, 0.14, 1174.7, 1174.7, 0.14 * g, { decay: 14 })
    case 'send': return tone(L, R, t, 0.08, 600, 980, 0.18 * g, { decay: 25, pan: 0.3 })
    case 'receive': return tone(L, R, t, 0.08, 980, 620, 0.18 * g, { decay: 25, pan: -0.3 })
    case 'beep': return tone(L, R, t, 0.09, 1800, 1800, 0.08 * g, { decay: 10, shape: 'square' })
    default: return tone(L, R, t, 0.08, 600, 800, 0.2 * g, { decay: 30 })
  }
}

function wav(L, R, gain) {
  const n = L.length
  const buf = Buffer.alloc(44 + n * 4)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * gain * 32767))), 44 + i * 4)
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * gain * 32767))), 46 + i * 4)
  }
  return buf
}
