// Numbered steps on a gold thread; the last badge is the accent.
import { el, esc, icon, words, slots, hook } from '../kit.js'
import { fit } from '../ui.js'

const css = `
.st-list { position: absolute; inset: 0; }
.st-track, .st-fill { position: absolute; left: 66px; width: 6px; margin-left: -3px; border-radius: 3px; }
.st-track { background: rgba(201, 162, 78, .28); }
.st-fill { background: linear-gradient(180deg, #c9a24e, #f4dfa6 50%, #c9a24e); transform-origin: 50% 0; }
.st-item { position: absolute; left: 0; right: 0; display: flex; align-items: center; gap: 34px; }
.st-badge { position: relative; flex: none; width: 132px; height: 132px; border-radius: 50%; background: var(--paper); border: 4px solid var(--gold); color: var(--burgundy); display: flex; align-items: center; justify-content: center; }
.st-badge .ic { width: 54px; height: 54px; }
.st-badge.last { background: var(--burgundy); color: var(--gold-light); border-color: var(--gold-light); }
.st-n { position: absolute; top: -10px; right: -12px; padding: 7px 11px; border-radius: 99px; background: var(--gold); color: var(--band); font: 800 19px/1 var(--sans); letter-spacing: .04em; }
.st-pulse { position: absolute; inset: -4px; border-radius: 50%; border: 4px solid var(--gold); }
.st-card { flex: 1; min-width: 0; padding: 26px 32px; border-radius: 28px; background: var(--paper); }
.st-title { font: 640 46px/1.08 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.015em; color: var(--band); }
.st-title .w { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: .1em; margin-bottom: -.1em; }
.st-title .wi { display: inline-block; }
.st-text { margin-top: 10px; font: 500 28px/1.3 var(--sans); color: #6b4a45; }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats } = ctx
    const start = hook(ctx, L)
    const n = beats.length
    const ROW = 236, W = 900, H = n * ROW
    const { design } = fit(L.visual, W, H, { max: 1.25 })
    const list = el('div', 'st-list', design)
    const cy = i => i * ROW + ROW / 2
    const track = el('div', 'st-track', list)
    const fill = el('div', 'st-fill', list)
    Object.assign(track.style, { top: cy(0) + 'px', height: cy(n - 1) - cy(0) + 'px' })
    Object.assign(fill.style, { top: cy(0) + 'px', height: cy(n - 1) - cy(0) + 'px' })
    tl.fromTo(track, { scaleY: 0, transformOrigin: '50% 0' }, { scaleY: 1, duration: 0.9, ease: 'expo.inOut' }, start - 0.25)
    tl.fromTo(fill, { scaleY: 0 }, { scaleY: 0, duration: 0.01 }, 0)
    const sl = slots(start, ctx.oa - 1.1, n)
    const items = beats.map((b, i) => {
      const item = el('div', 'st-item', list)
      item.style.top = cy(i) - 66 + 'px'
      const badge = el('div', 'st-badge' + (i === n - 1 ? ' last' : ''), item, icon(b.icon || 'check'))
      const nEl = el('span', 'st-n', badge, String(i + 1).padStart(2, '0'))
      const card = el('div', 'st-card shadow', item)
      const title = el('div', 'st-title', card)
      const tw = words(title, b.title, { mark: false })
      const text = el('div', 'st-text', card, esc(b.text))
      item.style.top = cy(i) - item.offsetHeight / 2 + 'px'
      return { item, badge, nEl, card, tw, text }
    })
    items.forEach((it, i) => {
      const at = sl[i].at
      if (i > 0) {
        tl.to(fill, { scaleY: (cy(i) - cy(0)) / (cy(n - 1) - cy(0)), duration: 0.6, ease: 'power3.inOut' }, at - 0.35)
        tl.to(items[i - 1].item, { opacity: 0.45, duration: 0.5, ease: 'power2.out' }, at)
      }
      tl.fromTo(it.badge, { scale: 0, rotation: -40 }, { scale: 1, rotation: 0, duration: 0.7, ease: 'back.out(2)' }, at)
      tl.fromTo(it.nEl, { scale: 0 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' }, at + 0.25)
      tl.fromTo(it.card, { opacity: 0, x: 60 }, { opacity: 1, x: 0, duration: 0.8, ease: 'expo.out' }, at + 0.1)
      tl.fromTo(it.tw, { yPercent: 110 }, { yPercent: 0, duration: 0.6, ease: 'expo.out', stagger: 0.05 }, at + 0.22)
      tl.fromTo(it.text, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, at + 0.4)
      ctx.cue(at, 'pop')
    })
    const end = sl[n - 1].at + 1.3
    tl.to(items.slice(0, -1).map(it => it.item), { opacity: 1, duration: 0.6, ease: 'power2.out', stagger: 0.08 }, end)
    const last = items[n - 1].badge
    const pulse = el('div', 'st-pulse', last)
    tl.fromTo(pulse, { scale: 1, opacity: 0.8 }, { scale: 1.7, opacity: 0, duration: 1.1, ease: 'power2.out', repeat: 2 }, sl[n - 1].at + 0.6)
    ctx.cue(end, 'shimmer', 0.6)
  },
}
