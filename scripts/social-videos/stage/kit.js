// Motion kit shared by every template: text, hook, captions, background, outro, counters.
// Everything is added to ctx.tl (one paused timeline) so a frame is just tl.seek(t).
import { ICONS } from './icons.js'

const g = window.gsap

export function el(tag, cls, parent, html) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (html != null) n.innerHTML = html
  if (parent) parent.appendChild(n)
  return n
}

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export const plain = s => String(s).replace(/\*/g, '')

export function icon(name, cls = '') {
  const body = ICONS[name]
  if (!body) throw new Error(`icon not bundled: ${name} (run node build-icons.mjs)`)
  return `<span class="ic ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg></span>`
}

export const inr = (n, dec = 0) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
export const num = (n, dec = 0) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })

// Seeded PRNG (mulberry32) so a video looks the same on every render.
export function rng(seed) {
  let h = 1779033703
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19)
  let a = h >>> 0
  const r = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  r.range = (lo, hi) => lo + r() * (hi - lo)
  r.pick = arr => arr[Math.floor(r() * arr.length)]
  return r
}

// Masked words; *stars* mark accent words, punctuation right after a star stays glued to its word.
export function words(host, text, { mark = true } = {}) {
  const groups = []
  let prevTrail = true
  String(text).split('*').forEach((seg, i) => {
    const acc = i % 2 === 1
    const ws = seg.trim().split(/\s+/).filter(Boolean)
    ws.forEach((w, j) => {
      const glue = j === 0 && groups.length && !/^\s/.test(seg) && !prevTrail
      if (glue) groups[groups.length - 1].push({ w, acc })
      else groups.push([{ w, acc }])
    })
    if (ws.length) prevTrail = /\s$/.test(seg)
    else if (seg.length) prevTrail = true
  })
  const inner = []
  groups.forEach((grp, i) => {
    if (i) host.appendChild(document.createTextNode(' '))
    const w = el('span', 'w', host)
    for (const p of grp) {
      const wi = el('span', 'wi' + (p.acc ? ' acc' : ''), w, esc(p.w))
      if (p.acc && mark) el('span', 'mk', wi)
      inner.push(wi)
    }
  })
  return inner
}

// Shrinks font-size until the node fits its width and, if given, a height.
export function fitText(node, { max, min, height }) {
  let size = max
  const W = node.parentElement.clientWidth
  node.style.fontSize = size + 'px'
  while (size > min && (node.scrollWidth > W + 1 || (height && node.scrollHeight > height + 1))) {
    size -= 2
    node.style.fontSize = size + 'px'
  }
  return size
}

export function slots(t0, t1, n) {
  const d = (t1 - t0) / n
  return Array.from({ length: n }, (_, i) => ({ at: t0 + i * d, dur: d, end: t0 + (i + 1) * d }))
}

// Position of a node inside an ancestor in layout pixels (transforms ignored).
export function offset(node, ancestor) {
  let x = 0, y = 0, n = node
  while (n && n !== ancestor) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent }
  return { x, y, w: node.offsetWidth, h: node.offsetHeight, cx: x + node.offsetWidth / 2, cy: y + node.offsetHeight / 2 }
}

export function layout(ctx, kind = 'split') {
  const scene = el('div', 'scene' + (kind === 'full' ? ' full' : ''), ctx.root)
  const copy = el('div', 'copy', scene)
  const grp = el('div', 'hook-grp', copy)
  const eyebrow = ctx.video.eyebrow ? el('div', 'eyebrow', grp, `<span class="dot"></span>${esc(ctx.video.eyebrow)}`) : null
  const head = el('h1', 'head', grp)
  const caps = el('div', 'caps', copy)
  const visual = el('div', 'visual', scene)
  return { scene, copy, grp, eyebrow, head, caps, visual }
}

const HEAD_MAX = { '9x16': 7.6, '4x5': 6.6, '1x1': 6.0, '16x9': 6.2 }

// The hook: words rise in big and centred, hold, then fly to their title spot (mode 'title'),
// stay put (mode 'keep') or leave the frame (mode 'out'). Returns when beats may start.
export function hook(ctx, L, { mode = 'title', size, lines = 3 } = {}) {
  const { tl, video } = ctx
  const u = ctx.u
  const inner = words(L.head, video.hook)
  const max = (size || HEAD_MAX[ctx.fmt]) * u
  fitText(L.head, { max, min: 3.6 * u, height: max * 1.06 * lines + 4 })
  const r = L.grp.getBoundingClientRect()
  const s0 = mode === 'keep' ? 1 : Math.max(1, Math.min(1.5, (ctx.W * 0.84) / r.width, (ctx.H * 0.5) / r.height))
  const dx = ctx.W / 2 - (r.left + r.width / 2)
  const dy = ctx.H * 0.46 - (r.top + r.height / 2)
  if (mode !== 'keep') tl.fromTo(L.grp, { x: dx, y: dy, scale: s0 }, { x: dx, y: dy, scale: s0, duration: 0.01 }, 0)
  // Frame 0 is the finished poster (feeds use it as the thumbnail); the motion starts on the next beat.
  const T = 0.3
  if (mode !== 'keep') tl.fromTo(L.grp, { scale: s0 }, { scale: s0 * 1.05, duration: 2.0 - T, ease: 'power2.out' }, T)
  tl.fromTo(inner.map(i => i.parentNode), { yPercent: 0 }, { yPercent: -10, duration: 0.22, ease: 'power2.out', yoyo: true, repeat: 1, stagger: 0.045 }, T)
  const marks = L.head.querySelectorAll('.mk')
  if (marks.length) tl.fromTo(marks, { scaleY: 1 }, { scaleY: 1.35, duration: 0.25, ease: 'power2.out', yoyo: true, repeat: 1, stagger: 0.08 }, T + inner.length * 0.045)
  ctx.cue(T - 0.05, 'swell')
  if (mode === 'title') {
    tl.to(L.grp, { x: 0, y: 0, scale: 1, duration: 0.8, ease: 'expo.inOut' }, 2.0)
    ctx.cue(1.98, 'whoosh')
  } else if (mode === 'out') {
    tl.to(L.grp, { yPercent: -40, opacity: 0, duration: 0.5, ease: 'power3.in' }, 2.0)
    ctx.cue(1.98, 'whoosh')
  }
  ctx.coverAt = 1.85
  return 2.55
}

// Beat captions under the headline: each line rises in on its slot and lifts out on the next.
export function captions(ctx, L, texts, sl, { pips = true } = {}) {
  const { tl } = ctx
  const u = ctx.u
  const lines = texts.map(t => {
    const c = el('div', 'cap', L.caps)
    return { c, inner: words(c, t, { mark: false }) }
  })
  for (const { c } of lines) fitText(c, { max: (ctx.fmt === '16x9' ? 3.4 : 3.6) * u, min: 2.6 * u, height: 3.6 * u * 1.3 * 2 + 4 })
  const pipEls = pips && texts.length > 1 ? Array.from({ length: texts.length }, () => null) : []
  if (pipEls.length) {
    const row = el('div', 'pips', L.copy)
    pipEls.forEach((_, i) => { pipEls[i] = el('span', 'pip', row) })
    tl.fromTo(row, { opacity: 0 }, { opacity: 1, duration: 0.4 }, sl[0].at)
  }
  lines.forEach(({ c, inner }, i) => {
    const s = sl[i]
    tl.fromTo(inner, { yPercent: 110 }, { yPercent: 0, duration: 0.6, ease: 'expo.out', stagger: 0.03 }, s.at + 0.1)
    if (pipEls[i]) tl.fromTo(pipEls[i], { width: 1.1 * u, opacity: 0.2 }, { width: 4.2 * u, opacity: 0.85, duration: 0.5, ease: 'expo.out' }, s.at + 0.1)
    if (i < lines.length - 1) {
      // Gone before the next line rises, so two lines never share the frame.
      tl.to(c, { yPercent: -35, opacity: 0, duration: 0.25, ease: 'power2.in' }, sl[i + 1].at - 0.3)
      if (pipEls[i]) tl.to(pipEls[i], { width: 1.1 * u, opacity: 0.35, duration: 0.4, ease: 'power2.inOut' }, sl[i + 1].at)
    }
  })
  return lines
}

export function countUp(ctx, node, { to, from = 0, at, dur = 1.4, fmt = v => num(v), ease = 'expo.out' }) {
  const o = { v: from }
  node.textContent = fmt(from)
  ctx.tl.to(o, { v: to, duration: dur, ease, onUpdate: () => { node.textContent = fmt(o.v) } }, at)
}

export function drawPath(ctx, path, at, dur = 1, ease = 'power2.inOut') {
  const len = path.getTotalLength()
  path.style.strokeDasharray = `${len} ${len}`
  ctx.tl.fromTo(path, { strokeDashoffset: len }, { strokeDashoffset: 0, duration: dur, ease }, at)
  return len
}

// Slow drifting blobs, gold rings and a dot grid behind every scene.
export function background(ctx) {
  const { tl, rand, D } = ctx
  const bg = el('div', 'bg', ctx.root)
  const dots = el('div', 'dots', bg)
  tl.fromTo(dots, { x: 0, y: 0 }, { x: -2.1 * ctx.u, y: -4.2 * ctx.u, duration: D, ease: 'none' }, 0)
  const S = Math.max(ctx.W, ctx.H)
  const spots = [[-0.18, -0.12], [0.62, 0.58], [0.7, -0.08]]
  spots.forEach(([fx, fy], i) => {
    const b = el('div', 'blob', bg)
    const size = S * rand.range(0.42, 0.62)
    Object.assign(b.style, { width: size + 'px', height: size + 'px', left: fx * ctx.W + 'px', top: fy * ctx.H + 'px', background: `var(--blob-${(i % 2) + 1})` })
    tl.fromTo(b, { rotation: rand.range(-20, 20), scale: 0.92, x: 0, y: 0 }, { rotation: `+=${rand.range(18, 40)}`, scale: 1.06, x: rand.range(-40, 40), y: rand.range(-50, 50), duration: D, ease: 'sine.inOut' }, 0)
  })
  for (let i = 0; i < 2; i++) {
    const r = el('div', 'ring', bg)
    const size = S * (i ? 0.34 : 0.22)
    Object.assign(r.style, { width: size + 'px', height: size + 'px', left: (i ? 0.66 : 0.06) * ctx.W + 'px', top: (i ? 0.08 : 0.74) * ctx.H + 'px' })
    tl.fromTo(r, { rotation: rand.range(0, 360) }, { rotation: `+=${i ? 70 : -90}`, duration: D, ease: 'none' }, 0)
  }
  return bg
}

const OUTRO_CHIPS = [['globe', 'Your own subdomain'], ['truck', 'Razorpay and Delhivery built in'], ['receipt', 'GST-ready invoices']]

// Burgundy band wipe, the CTA, the URL with a gold zari thread, then the three hero chips.
export function outro(ctx) {
  const { tl, oa, video } = ctx
  const o = el('div', 'outro', ctx.root)
  const b1 = el('div', 'o-blob', o)
  const S = Math.max(ctx.W, ctx.H)
  Object.assign(b1.style, { width: S * 0.55 + 'px', height: S * 0.55 + 'px', left: -S * 0.2 + 'px', top: -S * 0.16 + 'px' })
  const ring = el('div', 'o-ring', o)
  Object.assign(ring.style, { width: S * 0.3 + 'px', height: S * 0.3 + 'px', right: -S * 0.08 + 'px', bottom: S * 0.04 + 'px' })
  const box = el('div', 'o-in', o)
  const eb = el('div', 'o-eyebrow', box, 'Jeffi Commerce')
  const cta = el('div', 'o-cta', box)
  const ctaWords = words(cta, video.cta, { mark: false })
  fitText(cta, { max: (ctx.fmt === '9x16' ? 8 : 7.2) * ctx.u, min: 4.5 * ctx.u, height: 8 * ctx.u * 1.05 * 2 + 4 })
  const url = el('div', 'o-url', box)
  const chars = [...ctx.url].map(ch => el('span', 'ch', url, esc(ch)))
  const zari = el('div', 'zari', url)
  const sh = el('div', 'sh', zari)
  const chips = el('div', 'o-chips', box)
  const chipEls = OUTRO_CHIPS.map(([ic, t]) => el('div', 'chip', chips, `${icon(ic)}<span>${esc(t)}</span>`))

  tl.fromTo(o, { clipPath: 'circle(0% at 50% 62%)' }, { clipPath: 'circle(150% at 50% 62%)', duration: 0.8, ease: 'expo.inOut' }, oa)
  tl.fromTo(b1, { scale: 0.7, rotation: -10 }, { scale: 1.05, rotation: 12, duration: ctx.D - oa, ease: 'sine.out' }, oa)
  tl.fromTo(ring, { scale: 0.6, rotation: 0, opacity: 0 }, { scale: 1, rotation: 60, opacity: 1, duration: ctx.D - oa, ease: 'expo.out' }, oa + 0.2)
  // The text rises inside the growing circle, so no frame shows the band without it.
  tl.fromTo(eb, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }, oa + 0.05)
  tl.fromTo(ctaWords, { yPercent: 115 }, { yPercent: 0, duration: 0.8, ease: 'expo.out', stagger: 0.07 }, oa + 0.15)
  tl.fromTo(chars, { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, duration: 0.5, ease: 'expo.out', stagger: 0.022 }, oa + 0.65)
  tl.fromTo(zari, { scaleX: 0 }, { scaleX: 1, duration: 0.7, ease: 'power3.inOut' }, oa + 1.0)
  tl.fromTo(sh, { left: '-20%' }, { left: '100%', duration: 1.1, ease: 'power2.inOut' }, oa + 1.55)
  tl.fromTo(chipEls, { opacity: 0, y: 18, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.55, ease: 'back.out(1.6)', stagger: 0.1 }, oa + 1.05)
  ctx.cue(oa - 0.7, 'riser')
  ctx.cue(oa, 'whoosh')
  ctx.cue(oa + 0.9, 'ding')
  chipEls.forEach((_, i) => ctx.cue(oa + 1.45 + i * 0.12, 'pop', 0.5))
}
