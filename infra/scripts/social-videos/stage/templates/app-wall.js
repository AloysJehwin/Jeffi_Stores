// The store apps fly into a grid, groups light up in turn, then the count lands.
// Apps and groups are read from controller-service apps.ts (content/i18n.mjs), so the count is exact.
import { el, esc, icon, slots, hook, captions, countUp } from '../kit.js'
import { fit } from '../ui.js'

const css = `
.aw { position: absolute; inset: 0; }
.aw-grid { display: grid; gap: 12px; }
.aw-t { position: relative; height: 128px; padding: 18px 8px 0; border-radius: 22px; background: var(--paper); display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
.aw-t .ic { width: 42px; height: 42px; color: var(--burgundy); }
.aw-t span { font: 620 14px/1.15 var(--sans); color: var(--band); max-height: 2.3em; overflow: hidden; }
.aw-t .ring { position: absolute; inset: -3px; border-radius: 24px; border: 4px solid var(--gold); opacity: 0; }
.aw-lbl { position: absolute; left: 50%; top: 10px; padding: calc(14px * var(--k)) calc(24px * var(--k)); border-radius: 99px; background: var(--burgundy); color: var(--gold-light); font: 700 calc(26px * var(--k))/1 var(--sans); white-space: nowrap; z-index: 5; }
.aw-count { position: absolute; left: 50%; top: 50%; padding: calc(34px * var(--k)) calc(50px * var(--k)); border-radius: 36px; background: var(--band); color: var(--band-text); text-align: center; white-space: nowrap; z-index: 5; }
.aw-count b { font: 700 calc(96px * var(--k))/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--gold-light); }
.aw-count span { display: block; margin-top: 10px; font: 600 calc(28px * var(--k))/1 var(--sans); }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.1, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const groups = data.groups || []
    const apps = groups.flatMap(g => g.apps.map(a => ({ ...a, group: g.key })))
    const cols = { '9x16': 6, '4x5': 8, '1x1': 9, '16x9': 10 }[ctx.fmt]
    const rows = Math.ceil(apps.length / cols)
    const TW = 128, gap = 12
    const W = cols * TW + (cols - 1) * gap, H = rows * 128 + (rows - 1) * gap + 100
    const f = fit(L.visual, W, H, { max: 1.2 })
    const aw = el('div', 'aw', f.design)
    // Label and count stay readable however small the wall is scaled.
    aw.style.setProperty('--k', Math.max(1, 0.75 / f.s))
    const grid = el('div', 'aw-grid', aw)
    grid.style.gridTemplateColumns = `repeat(${cols}, ${TW}px)`
    grid.style.marginTop = '100px'
    const tiles = apps.map(a => {
      const t = el('div', 'aw-t shadow', grid, `${icon(a.icon)}<span>${esc(a.name)}</span><i class="ring"></i>`)
      t.dataset.group = a.group
      return t
    })
    const lbl = el('div', 'aw-lbl', aw)
    const count = el('div', 'aw-count shadow', aw, `<b>0</b><span>apps in ${groups.length} areas</span>`)

    tiles.forEach(t => {
      tl.fromTo(t, { x: rand.range(-500, 500), y: rand.range(-700, 500), rotation: rand.range(-50, 50), scale: 0.3, opacity: 0 }, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.3 + rand.range(0, 1.1))
    })
    ctx.cue(2.3, 'whoosh'); ctx.cue(2.8, 'shimmer', 0.7)
    tl.set([lbl, count], { opacity: 0 }, 0)
    tl.set(lbl, { xPercent: -50 }, 0)
    tl.set(count, { xPercent: -50, yPercent: -50 }, 0)

    // Middle beats light up one group each: the entry's focus first, then the largest groups.
    const order = [...groups].sort((a, b) => b.apps.length - a.apps.length).map(g => g.key)
    if (data.focus) order.unshift(data.focus)
    const picks = [...new Set(order)]
    const mid = beats.length - 2
    for (let i = 0; i < mid; i++) {
      const key = picks[i % picks.length]
      const g = groups.find(x => x.key === key)
      const { at, end } = sl[i + 1]
      const on = tiles.filter(t => t.dataset.group === key)
      const off = tiles.filter(t => t.dataset.group !== key)
      tl.to(off, { opacity: 0.18, scale: 0.94, duration: 0.5, ease: 'power3.out' }, at)
      tl.to(on, { opacity: 1, scale: 1.06, duration: 0.5, ease: 'back.out(2)', stagger: 0.04 }, at)
      tl.to(on.map(t => t.querySelector('.ring')), { opacity: 1, duration: 0.3, stagger: 0.04 }, at + 0.1)
      tl.call(() => { lbl.textContent = g ? g.name : key }, null, at)
      tl.fromTo(lbl, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.45, ease: 'back.out(2)', immediateRender: false }, at + 0.1)
      tl.to(lbl, { opacity: 0, duration: 0.25 }, end - 0.25)
      tl.to(on.map(t => t.querySelector('.ring')), { opacity: 0, duration: 0.25 }, end - 0.25)
      tl.to(tiles, { opacity: 1, scale: 1, duration: 0.4 }, end - 0.2)
      ctx.cue(at, 'pop')
    }
    const last = sl[sl.length - 1].at
    tl.to(tiles, { opacity: 0.35, duration: 0.5 }, last)
    tl.fromTo(count, { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.6, ease: 'back.out(1.8)', immediateRender: false }, last + 0.1)
    countUp(ctx, count.querySelector('b'), { to: apps.length, at: last + 0.2, dur: 1.2 })
    ctx.cue(last + 0.2, 'count', 1.2)
  },
}
