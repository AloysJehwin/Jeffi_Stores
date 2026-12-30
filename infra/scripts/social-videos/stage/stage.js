// Stage runtime. render.mjs calls window.__setup(spec) once per video and format, then
// window.__seek(t) for every frame. ?preview=<id>&f=<fmt> adds a scrubber (render box only).
import * as kit from './kit.js'

const g = window.gsap
g.registerPlugin(window.MotionPathPlugin)
g.ticker.lagSmoothing(0)
g.config({ force3D: false, nullTargetWarn: true })

const root = document.getElementById('stage')
const URL_TEXT = 'ecom.jeffistores.in'
const FONTS = [
  ['620 40px "Fraunces Variable"', 'Aa'], ['500 40px "Inter Variable"', 'Aa'], ['700 40px "Inter Variable"', 'Aa'],
  ['600 40px "Noto Sans Devanagari"', 'अभी'], ['700 40px "Noto Sans Bengali"', 'এখনই'], ['700 40px "Noto Sans Gujarati"', 'હમણાં'],
  ['700 40px "Noto Sans Tamil"', 'இப்போது'], ['700 40px "Noto Sans Telugu"', 'ఇప్పుడే'], ['700 40px "Noto Sans Kannada"', 'ಈಗ'],
  ['700 40px "Noto Sans Malayalam"', 'ഇപ്പോൾ'],
]
const styled = new Set()
let tl = null

async function loadFonts() {
  const missing = []
  for (const [spec, text] of FONTS) {
    const faces = await document.fonts.load(spec, text)
    if (!faces.length) missing.push(spec)
  }
  if (missing.length) throw new Error(`fonts did not load (npm install in infra/scripts/social-videos?): ${missing.join('; ')}`)
}

window.__setup = async spec => {
  const { video, fmt, W, H } = spec
  if (tl) tl.kill()
  root.innerHTML = ''
  Object.assign(root.style, { width: W + 'px', height: H + 'px' })
  root.dataset.f = fmt
  root.dataset.theme = video.theme || 'sand'
  const u = Math.min(W, H) / 100
  root.style.setProperty('--u', u + 'px')
  await loadFonts()
  const mod = (await import(`./templates/${video.template}.js`)).default
  if (mod.css && !styled.has(video.template)) {
    styled.add(video.template)
    kit.el('style', '', document.head, mod.css)
  }
  tl = g.timeline({ paused: true, defaults: { ease: 'expo.out' } })
  const D = video.duration
  const ctx = {
    root, video, fmt, W, H, D, u, tl,
    data: video.data || {}, beats: video.beats || [],
    vertical: fmt !== '16x9', oa: D - 3.4, url: URL_TEXT,
    rand: kit.rng(video.id), cues: [], coverAt: 1.85,
  }
  ctx.cue = (t, kind, gain = 1) => ctx.cues.push({ t: Math.round(t * 1000) / 1000, kind, gain })
  kit.background(ctx)
  const L = kit.layout(ctx, mod.layout || 'split')
  await mod.build(ctx, L)
  kit.outro(ctx)
  tl.set({}, {}, D)
  tl.seek(0, false)
  window.__tl = tl
  return { duration: D, cover: ctx.coverAt, cues: ctx.cues.sort((a, b) => a.t - b.t) }
}

window.__seek = t => { tl.seek(t, false) }

async function preview() {
  const q = new URLSearchParams(location.search)
  const id = q.get('preview')
  if (!id) return
  const fmt = q.get('f') || '9x16'
  const spec = await (await fetch(`/spec/${encodeURIComponent(id)}/${fmt}.json`)).json()
  const info = await window.__setup(spec)
  const k = Math.min(innerWidth / spec.W, (innerHeight - 56) / spec.H)
  root.style.transformOrigin = '0 0'
  root.style.transform = `scale(${k})`
  const bar = kit.el('div', 'pv-bar', document.body, `<button>Play</button><input type="range" min="0" max="${info.duration}" step="0.0333" value="0"><span>0.00</span>`)
  const [btn, range, label] = bar.children
  let playing = false, start = 0
  const show = t => { window.__seek(t); range.value = t; label.textContent = t.toFixed(2) }
  range.oninput = () => { playing = false; btn.textContent = 'Play'; show(+range.value) }
  btn.onclick = () => {
    playing = !playing
    btn.textContent = playing ? 'Pause' : 'Play'
    start = performance.now() / 1000 - +range.value
    const loop = () => {
      if (!playing) return
      const t = performance.now() / 1000 - start
      if (t >= info.duration) { playing = false; btn.textContent = 'Play'; return show(info.duration) }
      show(t)
      requestAnimationFrame(loop)
    }
    loop()
  }
}
preview().catch(e => {
  const pre = document.createElement('pre')
  pre.style.color = '#f88'
  pre.textContent = e.stack
  document.body.append(pre)
})
