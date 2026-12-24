// One app's card: its features tick in one per beat.
import { el, esc, icon, slots, hook } from '../kit.js'
import { fit, refit } from '../ui.js'

const css = `
.cl { position: absolute; left: 0; right: 0; top: 0; padding: 34px 36px 26px; border-radius: 32px; background: var(--paper); color: var(--band); }
.cl-head { display: flex; align-items: center; gap: 22px; padding-bottom: 26px; border-bottom: 2px solid #f0e6d4; }
.cl-ic { width: 92px; height: 92px; border-radius: 26px; background: var(--burgundy); color: var(--gold-light); display: flex; align-items: center; justify-content: center; flex: none; }
.cl-ic .ic { width: 46px; height: 46px; }
.cl-name { flex: 1; font: 650 42px/1.08 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.015em; }
.cl-row { display: flex; align-items: center; gap: 20px; min-height: 104px; padding: 18px 4px; border-bottom: 1.5px solid #f3ebdd; font: 580 28px/1.3 var(--sans); }
.cl-row:last-child { border-bottom: 0; }
.cl-row .ri { width: 50px; height: 50px; border-radius: 14px; background: var(--rose); color: var(--burgundy); display: flex; align-items: center; justify-content: center; flex: none; }
.cl-row .ri .ic { width: 26px; height: 26px; }
.cl-row .tx { flex: 1; }
.cl-ck { width: 46px; height: 46px; border-radius: 50%; border: 3px solid #d9c7a7; display: flex; align-items: center; justify-content: center; flex: none; }
.cl-ck svg { width: 26px; height: 26px; }
.cl-glow { position: absolute; inset: -3px; border-radius: 34px; border: 4px solid var(--gold); pointer-events: none; }
`
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data } = ctx
    const start = hook(ctx, L)
    const f = fit(L.visual, 880, 700, { max: 1.2 })
    const card = el('div', 'cl shadow', f.design)
    const head = el('div', 'cl-head', card, `<div class="cl-ic">${icon(data.icon || 'sparkles')}</div><div class="cl-name">${esc(data.app || '')}</div><span class="pill gold">App</span>`)
    const rows = beats.map(b => el('div', 'cl-row', card, `${b.icon ? `<span class="ri">${icon(b.icon)}</span>` : ''}<span class="tx">${esc(b.text)}</span><span class="cl-ck">${CHECK}</span>`))
    refit(f, card.offsetHeight, { max: 1.2 })
    const glow = el('div', 'cl-glow', card)

    tl.fromTo(card, { y: 120, opacity: 0, rotation: 3 }, { y: 0, opacity: 1, rotation: 0, duration: 1.1, ease: 'expo.out' }, 2.15)
    tl.fromTo(head.querySelector('.cl-ic'), { scale: 0, rotation: -60 }, { scale: 1, rotation: 0, duration: 0.7, ease: 'back.out(2)' }, 2.35)
    ctx.cue(2.15, 'whoosh', 0.6)
    tl.set(rows, { opacity: 0.18 }, 0)
    tl.set(glow, { opacity: 0 }, 0)
    const sl = slots(start, ctx.oa - 0.6, beats.length)
    rows.forEach((r, i) => {
      const { at } = sl[i]
      const ck = r.querySelector('.cl-ck')
      const path = ck.querySelector('path')
      path.style.strokeDasharray = '22 22'
      tl.to(r, { opacity: 1, duration: 0.4 }, at)
      tl.fromTo(r.querySelector('.tx'), { x: 30 }, { x: 0, duration: 0.6, ease: 'expo.out' }, at)
      tl.to(ck, { backgroundColor: '#3f7a4a', borderColor: '#3f7a4a', duration: 0.25 }, at + 0.35)
      tl.fromTo(ck, { scale: 0.7 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', immediateRender: false }, at + 0.35)
      tl.fromTo(path, { strokeDashoffset: 22 }, { strokeDashoffset: 0, duration: 0.35, ease: 'power2.out' }, at + 0.4)
      ctx.cue(at + 0.4, 'tick')
    })
    const end = ctx.oa - 0.9
    tl.fromTo(glow, { opacity: 0, scale: 1.03 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'power3.out', immediateRender: false }, end)
    ctx.cue(end, 'shimmer', 0.6)
  },
}
