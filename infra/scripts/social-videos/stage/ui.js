// Mock-up parts: a fitted design box, phone, browser, product art, QR, barcode, taps, stamps.
import { el, esc, icon } from './kit.js'
import { KINDS } from './art.js'

const g = window.gsap

// A design-size box scaled to fit the host; animate `design`, the camera moves `wrap`.
// zoom > 1 lets a tall design overflow the host's height, for camera() to pan across.
export function fit(host, w, h, { pad = 0, max = 1.6, zoom = 1 } = {}) {
  const wrap = el('div', 'fit', host)
  const design = el('div', 'design mock', wrap)
  design.style.width = w + 'px'
  design.style.height = h + 'px'
  const s = Math.min((host.clientWidth - pad * 2) / w, ((host.clientHeight - pad * 2) / h) * zoom, max)
  g.set(wrap, { width: w, height: h, x: -w / 2, y: -h / 2, scale: s, transformOrigin: '50% 50%' })
  return { host, wrap, design, s, w, h }
}

// Re-scales a fitted box once its content height is known.
export function refit(f, h, { pad = 0, max = 1.6, zoom = 1 } = {}) {
  f.h = h
  f.design.style.height = h + 'px'
  f.s = Math.min((f.host.clientWidth - pad * 2) / f.w, ((f.host.clientHeight - pad * 2) / h) * zoom, max)
  g.set(f.wrap, { height: h, y: -h / 2, scale: f.s })
  return f
}

// Pans a fitted design so design-y `y` sits mid-frame; clips with soft edges when it overflows.
export function camera(ctx, f) {
  const range = Math.max(0, (f.h - f.host.clientHeight / f.s) / 2)
  if (range > 0) {
    f.host.style.overflow = 'hidden'
    f.host.style.maskImage = f.host.style.webkitMaskImage = 'linear-gradient(transparent, #000 5%, #000 95%, transparent)'
  }
  const ty = y => -f.h / 2 + Math.max(-range, Math.min(range, f.h / 2 - y)) * f.s
  return {
    range,
    view: f.host.clientHeight / f.s,
    set: y => ctx.tl.set(f.wrap, { y: ty(y) }, 0),
    to: (y, at, dur = 0.9) => ctx.tl.to(f.wrap, { y: ty(y), duration: dur, ease: 'expo.inOut' }, at),
  }
}

export function phone(parent, { time = '10:30' } = {}) {
  const root = el('div', 'phone shadow', parent)
  const scr = el('div', 'scr', root)
  el('div', 'island', scr)
  el('div', 'sbar', scr, `<span>${time}</span><span class="sig"><b></b><i></i></span>`)
  el('div', 'home', scr)
  return { root, scr }
}

export function browser(parent, url) {
  const root = el('div', 'browser shadow', parent)
  el('div', 'bbar', root, `<div class="bdots"><span></span><span></span><span></span></div><div class="burl">${icon('lock')}<span>${esc(url)}</span></div><div style="width:60px"></div>`)
  const body = el('div', 'bbody', root)
  return { root, body }
}

export function art(parent, kind, i, cls = '') {
  const K = KINDS[kind] || KINDS.gifts
  const t = K.tiles[i % K.tiles.length]
  const a = el('div', 'art ' + cls, parent, `<span class="ab"></span>${icon(t.icon)}`)
  a.style.background = t.bg
  a.style.color = t.fg
  return a
}

export const kindCats = kind => (KINDS[kind] || KINDS.gifts).cats

// A decorative QR-style square (random modules, three finder patterns). It encodes nothing.
export function qr(rand, n = 25) {
  const finder = (x, y, ox, oy) => {
    const dx = x - ox, dy = y - oy
    if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null
    return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
  }
  let d = ''
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let on = finder(x, y, 0, 0) ?? finder(x, y, n - 7, 0) ?? finder(x, y, 0, n - 7)
      const quiet = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9)
      if (on === null) on = quiet ? false : rand() > 0.52
      if (on) d += `M${x} ${y}h1v1h-1z`
    }
  }
  return `<svg class="qr" viewBox="-1 -1 ${n + 2} ${n + 2}" shape-rendering="crispEdges"><rect x="-1" y="-1" width="${n + 2}" height="${n + 2}" fill="#fff"/><path d="${d}" fill="#2a1016"/></svg>`
}

export function barcode(rand, bars = 46) {
  let x = 0, d = ''
  for (let i = 0; i < bars; i++) {
    const w = 1 + Math.floor(rand() * 3)
    if (i % 2 === 0) d += `M${x} 0h${w}v40h-${w}z`
    x += w
  }
  return `<svg class="barcode" viewBox="0 0 ${x} 40" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${d}" fill="#2a1016"/></svg>`
}

// A finger tap: the ring lands, presses, ripples and fades.
export function tap(ctx, layer, x, y, at) {
  const t = el('div', 'tap', layer)
  g.set(t, { left: x, top: y })
  ctx.tl.fromTo(t, { opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, duration: 0.3, ease: 'power3.out' }, at - 0.32)
  ctx.tl.to(t, { scale: 0.8, duration: 0.1, ease: 'power2.in' }, at)
  ctx.tl.to(t, { scale: 1.25, opacity: 0, duration: 0.45, ease: 'power2.out' }, at + 0.1)
  ctx.cue(at, 'tap')
  return t
}

export function press(ctx, node, at) {
  ctx.tl.to(node, { scale: 0.95, duration: 0.1, ease: 'power2.in' }, at)
  ctx.tl.to(node, { scale: 1, duration: 0.35, ease: 'back.out(3)' }, at + 0.1)
}

export function stamp(ctx, parent, text, at, { color = '#7b1e3a', rot = -8, x = 0, y = 0 } = {}) {
  const s = el('div', 'stamp', parent, esc(text))
  s.style.color = color
  g.set(s, { left: x, top: y })
  ctx.tl.fromTo(s, { opacity: 0, scale: 2, rotation: rot - 10 }, { opacity: 1, scale: 1, rotation: rot, duration: 0.4, ease: 'back.out(2.2)' }, at)
  ctx.cue(at + 0.12, 'stamp')
  return s
}

export function burst(ctx, parent, x, y, at, { colors = ['#c9a24e', '#7b1e3a', '#f4dfa6', '#9b2d4f'], n = 14, r = 150 } = {}) {
  const b = el('div', 'burst', parent)
  g.set(b, { left: x, top: y })
  for (let i = 0; i < n; i++) {
    const dot = el('i', '', b)
    dot.style.background = colors[i % colors.length]
    const a = (i / n) * Math.PI * 2 + ctx.rand.range(-0.15, 0.15)
    const d = r * ctx.rand.range(0.7, 1.1)
    ctx.tl.fromTo(dot, { opacity: 0 }, { opacity: 1, duration: 0.05 }, at)
    ctx.tl.fromTo(dot, { x: 0, y: 0, scale: 0.4 }, { x: Math.cos(a) * d, y: Math.sin(a) * d, scale: ctx.rand.range(0.6, 1.2), duration: 0.8, ease: 'expo.out' }, at)
    ctx.tl.to(dot, { opacity: 0, duration: 0.4, ease: 'power1.in' }, at + 0.5)
  }
  return b
}

// Letters typed one by one into a node.
export function type(ctx, node, text, at, cps = 22) {
  const o = { n: 0 }
  node.textContent = ''
  const dur = Math.max(0.3, text.length / cps)
  ctx.tl.to(o, { n: text.length, duration: dur, ease: 'none', onUpdate: () => { node.textContent = text.slice(0, Math.round(o.n)) } }, at)
  ctx.cue(at, 'type', Math.min(1, dur))
  return at + dur
}

export function toast(ctx, scr, { ic = 'message-circle', title, sub }, at, hold = 2.2) {
  const t = el('div', 'toast shadow', scr, `<div class="ti">${icon(ic)}</div><div><div class="tt">${esc(title)}</div><div class="ts">${esc(sub)}</div></div>`)
  ctx.tl.fromTo(t, { yPercent: -160, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.6, ease: 'expo.out' }, at)
  if (hold) ctx.tl.to(t, { yPercent: -160, opacity: 0, duration: 0.45, ease: 'power3.in' }, at + hold)
  ctx.cue(at, 'notify')
  return t
}
