// A messy notebook page, wiped by a gold divider into the clean list in the app.
import { el, esc, icon, slots, hook, captions, drawPath } from '../kit.js'
import { fit } from '../ui.js'

const css = `
.ba-card { position: absolute; inset: 0; border-radius: 30px; overflow: hidden; isolation: isolate; }
.ba-book { background: #fffaf0 repeating-linear-gradient(180deg, transparent 0 63px, #d9e3ec 63px 65px); }
.ba-book::before { content: ""; position: absolute; top: 0; bottom: 0; left: 92px; width: 3px; background: #e7a6a6; }
.ba-btitle { position: absolute; left: 124px; top: 42px; font: 600 44px/1 var(--display); font-variation-settings: "SOFT" 100, "WONK" 1; color: #3b3350; }
.ba-note { position: absolute; left: 124px; font: 500 38px/1 var(--display); font-variation-settings: "SOFT" 100, "WONK" 1; color: #3b3350; white-space: nowrap; transform-origin: 0 50%; }
.ba-x { position: absolute; left: -8px; right: -8px; top: 52%; height: 4px; border-radius: 2px; background: #b4542b; transform-origin: 0 50%; }
.ba-scrib { position: absolute; overflow: visible; }
.ba-app { background: var(--paper); }
.ba-ahead { display: flex; align-items: center; justify-content: space-between; height: 96px; padding: 0 34px; border-bottom: 2px solid #f0e6d4; }
.ba-ahead b { font: 650 38px/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.ba-ahead .ic { width: 30px; height: 30px; color: #8a6c5e; }
.ba-tabs { display: flex; gap: 10px; padding: 18px 34px 6px; }
.ba-tabs span { padding: 10px 16px; border-radius: 99px; background: #f3ebdd; font: 650 17px/1 var(--sans); color: #6b4a45; }
.ba-tabs span:first-child { background: var(--band); color: var(--frame); }
.ba-row { display: flex; align-items: center; gap: 18px; height: 118px; margin: 0 22px; padding: 0 12px; border-bottom: 1.5px solid #f3ebdd; position: relative; isolation: isolate; }
.ba-row .ri { width: 58px; height: 58px; border-radius: 16px; background: var(--rose); color: var(--burgundy); display: flex; align-items: center; justify-content: center; flex: none; }
.ba-row .ri .ic { width: 28px; height: 28px; }
.ba-row .rt { flex: 1; min-width: 0; }
.ba-row .rt b { display: block; font: 680 25px/1.2 var(--sans); color: var(--band); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ba-row .rt span { font: 520 20px/1.5 var(--sans); color: #8a6c5e; }
.ba-row .pill { font-size: 18px; padding: 9px 14px; }
.ba-row .hl { position: absolute; inset: 8px 0; border-radius: 16px; background: rgba(201, 162, 78, .16); z-index: -1; transform-origin: 0 50%; }
.ba-tag { position: absolute; top: 26px; padding: 10px 16px; border-radius: 99px; font: 800 17px/1 var(--sans); letter-spacing: .14em; text-transform: uppercase; z-index: 5; }
.ba-tag.b { right: 26px; background: #f7e3d3; color: var(--warn); }
.ba-tag.a { right: 26px; background: #e3efdf; color: var(--ok); }
.ba-div { position: absolute; top: -20px; bottom: -20px; width: 6px; margin-left: -3px; border-radius: 3px; background: linear-gradient(180deg, transparent, #c9a24e 8%, #f4dfa6 50%, #c9a24e 92%, transparent); z-index: 10; }
.ba-knob { position: absolute; top: 50%; left: 50%; width: 76px; height: 76px; margin: -38px 0 0 -38px; border-radius: 50%; background: var(--burgundy); border: 4px solid var(--gold-light); color: var(--gold-light); display: flex; align-items: center; justify-content: center; }
.ba-knob .ic { width: 34px; height: 34px; }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const W = 820, H = 860
    const { design } = fit(L.visual, W, H, { max: 1.2 })
    tl.fromTo(design, { y: 140, rotation: 4, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    ctx.cue(2.15, 'paper')

    const book = el('div', 'ba-card ba-book shadow', design)
    el('div', 'ba-btitle', book, esc(data.before?.title || 'Notes'))
    el('div', 'ba-tag b', book, 'Before')
    const notes = (data.before?.notes || []).slice(0, 5).map((t, i) => {
      const n = el('div', 'ba-note', book, esc(t))
      n.style.top = 150 + i * 130 + 'px'
      n.style.left = 124 + rand.range(0, 60) + 'px'
      n.dataset.rot = rand.range(-4, 3).toFixed(2)
      return n
    })
    const app = el('div', 'ba-card ba-app shadow', design)
    el('div', 'ba-ahead', app, `<b>${esc(data.after?.title || 'Orders')}</b>`)
    el('div', 'ba-tabs', app, '<span>All</span><span>Prepaid</span><span>COD</span>')
    el('div', 'ba-tag a', app, 'After')
    const ICON = { ok: 'package-check', info: 'truck', warn: 'rotate-ccw' }
    const rowH = Math.min(150, Math.floor((H - 190) / Math.max(1, Math.min(5, (data.after?.rows || []).length)))) + 'px'
    const rows = (data.after?.rows || []).slice(0, 5).map(r => {
      const row = el('div', 'ba-row', app, `<span class="ri">${icon(ICON[r.tone] || 'package')}</span><span class="rt"><b>${esc(r.label)}</b><span>${esc(r.meta)}</span></span><span class="pill ${r.tone || 'ok'}">${esc(r.pill)}</span>`)
      el('span', 'hl', row)
      row.style.height = rowH
      return row
    })
    const div = el('div', 'ba-div', design, `<div class="ba-knob">${icon('chevron-right')}</div>`)

    // Pain: notes scribbled in, two crossed out, one circled.
    const a0 = sl[0].at
    notes.forEach((n, i) => {
      const t = Math.max(2.5, a0 - 0.3) + i * Math.min(0.32, (sl[0].dur - 0.6) / notes.length)
      tl.fromTo(n, { opacity: 0, x: -20, rotation: +n.dataset.rot - 6 }, { opacity: 1, x: 0, rotation: +n.dataset.rot, duration: 0.5, ease: 'back.out(1.8)' }, t)
      ctx.cue(t, 'scribble', 0.6)
    })
    const crossT = a0 + sl[0].dur * 0.6
    ;[0, 3].filter(i => notes[i]).forEach((i, k) => {
      const x = el('span', 'ba-x', notes[i])
      tl.fromTo(x, { scaleX: 0 }, { scaleX: 1, duration: 0.35, ease: 'power2.out' }, crossT + k * 0.25)
    })
    if (notes[2]) {
      const n = notes[2]
      const w = n.offsetWidth + 70, h = n.offsetHeight + 50
      const svg = el('div', 'ba-scrib', book, `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="M${w * 0.5} 6 C ${w * 0.95} 4, ${w - 4} ${h * 0.7}, ${w * 0.52} ${h - 6} S 4 ${h * 0.62}, ${w * 0.12} ${h * 0.2} S ${w * 0.62} 0, ${w * 0.7} 14" fill="none" stroke="#b4542b" stroke-width="4" stroke-linecap="round"/></svg>`)
      Object.assign(svg.style, { left: n.offsetLeft - 35 + 'px', top: n.offsetTop - 25 + 'px' })
      drawPath(ctx, svg.querySelector('path'), crossT + 0.45, 0.6, 'power2.inOut')
    }

    // Switch: the divider sweeps right to left and the app is revealed behind it.
    const a1 = (sl[1] || sl[0]).at
    tl.set(app, { clipPath: 'inset(0% 0% 0% 100%)' }, 0)
    tl.set(div, { left: W, opacity: 0 }, 0)
    tl.to(div, { opacity: 1, duration: 0.3 }, a1)
    tl.to(div, { left: 0, duration: 1.2, ease: 'expo.inOut' }, a1 + 0.15)
    tl.to(app, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.2, ease: 'expo.inOut' }, a1 + 0.15)
    tl.to(div, { opacity: 0, duration: 0.3 }, a1 + 1.3)
    ctx.cue(a1 + 0.15, 'swipe')
    tl.fromTo(rows, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out', stagger: 0.1 }, a1 + 0.6)

    // Result: statuses land one after another.
    const a2 = (sl[2] || sl[sl.length - 1]).at
    rows.forEach((r, i) => {
      const t = a2 + 0.1 + i * 0.28
      tl.fromTo(r.querySelector('.pill'), { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.4)' }, t)
      tl.fromTo(r.querySelector('.hl'), { scaleX: 0, opacity: 1 }, { scaleX: 1, duration: 0.4, ease: 'power3.out' }, t - 0.05)
      tl.to(r.querySelector('.hl'), { opacity: 0, duration: 0.5 }, t + 0.5)
      ctx.cue(t, 'pop', 0.7)
    })
  },
}
