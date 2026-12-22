// A festive motif drawing itself behind a coupon ticket and the season's prep list.
import { el, esc, icon, slots, hook, drawPath } from '../kit.js'
import { fit, refit, type } from '../ui.js'
import { motif } from '../motifs.js'

const css = `
.fv-motif { position: absolute; left: 50%; top: 50%; opacity: .55; pointer-events: none; }
.fv-motif svg { width: 100%; height: 100%; overflow: visible; }
.fv-spark { position: absolute; width: 8px; height: 8px; border-radius: 50%; background: #f4dfa6; box-shadow: 0 0 12px 4px rgba(244, 223, 166, .45); }
.fv-wrap { position: absolute; left: 0; right: 0; top: 0; display: flex; flex-direction: column; gap: 26px; }
.fv-ticket { position: relative; display: flex; align-items: stretch; border-radius: 22px; background: linear-gradient(120deg, #fffaf0, #f2e4c4); color: var(--band);
  -webkit-mask: radial-gradient(circle 24px at 0 50%, transparent 97%, #000) left / 51% 100% no-repeat, radial-gradient(circle 24px at 100% 50%, transparent 97%, #000) right / 51% 100% no-repeat; }
.fv-tl { width: 190px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: var(--burgundy); color: var(--gold-light); font: 800 17px/1 var(--sans); letter-spacing: .16em; text-transform: uppercase; }
.fv-tl .ic { width: 56px; height: 56px; }
.fv-tr { flex: 1; padding: 34px 40px; border-left: 3px dashed rgba(123, 30, 58, .35); }
.fv-code { display: inline-block; min-width: 2ch; padding: 10px 18px; border: 3px dashed var(--burgundy); border-radius: 14px; font: 800 54px/1 var(--sans); letter-spacing: .1em; color: var(--burgundy); }
.fv-line { margin-top: 16px; font: 560 25px/1.35 var(--sans); color: #6b4a45; }
.fv-shine { position: absolute; top: 0; bottom: 0; width: 30%; background: linear-gradient(100deg, transparent, rgba(255, 255, 255, .75), transparent); }
.fv-rows { display: grid; gap: 16px; }
.fv-row { display: flex; align-items: center; gap: 20px; padding: 20px 24px; border-radius: 24px; background: rgba(255, 253, 248, .96); color: var(--band); font: 600 28px/1.25 var(--sans); }
.fv-row .ri { width: 62px; height: 62px; border-radius: 18px; background: var(--burgundy); color: var(--gold-light); display: flex; align-items: center; justify-content: center; flex: none; }
.fv-row .ri .ic { width: 30px; height: 30px; }
.fv-row .ck { margin-left: auto; width: 42px; height: 42px; border-radius: 50%; border: 3px solid #d9c7a7; display: flex; align-items: center; justify-content: center; flex: none; color: #fff; }
.fv-row .ck .ic { width: 24px; height: 24px; }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand, D } = ctx
    const start = hook(ctx, L)

    // Rising sparks over the whole frame.
    const bg = ctx.root.querySelector('.bg')
    for (let i = 0; i < 26; i++) {
      const s = el('span', 'fv-spark', bg)
      const x = rand.range(0, ctx.W), y0 = ctx.H + rand.range(0, ctx.H * 0.6), size = rand.range(0.5, 1.4)
      tl.fromTo(s, { x, y: y0, scale: size, opacity: 0 }, { y: y0 - ctx.H * rand.range(0.8, 1.4), x: x + rand.range(-60, 60), duration: D, ease: 'none' }, 0)
      tl.to(s, { opacity: rand.range(0.4, 0.9), duration: 0.8, yoyo: true, repeat: Math.floor(D / 1.6), ease: 'sine.inOut' }, rand.range(0, 1.5))
    }

    const box = L.visual
    const size = Math.min(box.clientWidth, box.clientHeight) * 1.15
    const m = el('div', 'fv-motif', box, motif(data.motif))
    Object.assign(m.style, { width: size + 'px', height: size + 'px', marginLeft: -size / 2 + 'px', marginTop: -size / 2 + 'px' })
    tl.fromTo(m, { rotation: -20, scale: 0.85 }, { rotation: 25, scale: 1.05, duration: D, ease: 'sine.inOut' }, 0)
    const strokes = [...m.querySelectorAll('.mt')]
    strokes.forEach((p, i) => drawPath(ctx, p, 0.3 + (i / strokes.length) * 2.2, 1.4))
    tl.fromTo(m.querySelectorAll('.mf'), { scale: 0, transformOrigin: '50% 50%' }, { scale: 1, duration: 0.8, ease: 'back.out(1.8)', stagger: 0.05 }, 0.6)
    tl.fromTo(m.querySelectorAll('.fl'), { scaleY: 0.85, transformOrigin: '50% 100%' }, { scaleY: 1.12, duration: 0.35, ease: 'sine.inOut', yoyo: true, repeat: Math.floor(D / 0.35) - 1 }, 0)
    m.querySelectorAll('.tw').forEach(t => {
      tl.fromTo(t, { scale: 0.5, opacity: 0.4, transformOrigin: '50% 50%' }, { scale: 1.15, opacity: 1, duration: rand.range(0.5, 0.9), ease: 'sine.inOut', yoyo: true, repeat: Math.floor(D / 0.7) }, rand.range(0, 0.8))
    })
    ctx.cue(0.3, 'shimmer', 0.8)

    const f = fit(box, 860, 700, { max: 1.2 })
    const wrap = el('div', 'fv-wrap', f.design)
    let ticket = null, code = null, shine = null
    if (data.coupon) {
      ticket = el('div', 'fv-ticket shadow', wrap, `<div class="fv-tl">${icon('ticket-percent')}<span>Coupon</span></div><div class="fv-tr"><span class="fv-code">&nbsp;</span><div class="fv-line">${esc(data.coupon.line)}</div></div>`)
      code = ticket.querySelector('.fv-code')
      shine = el('div', 'fv-shine', ticket)
    }
    const rowsEl = el('div', 'fv-rows', wrap)
    const rows = beats.map(b => el('div', 'fv-row shadow', rowsEl, `<span class="ri">${icon(b.icon || 'sparkles')}</span><span>${esc(b.text)}</span><span class="ck">${icon('check')}</span>`))
    if (code) code.style.minWidth = `${data.coupon.code.length + 1}ch`
    refit(f, wrap.offsetHeight, { max: 1.2 })

    const sl = slots(start, ctx.oa - 0.1, beats.length)
    if (ticket) {
      const t = 2.35
      tl.fromTo(ticket, { y: -80, rotation: -6, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 0.9, ease: 'back.out(1.5)' }, t)
      ctx.cue(t, 'whoosh', 0.6)
      type(ctx, code, data.coupon.code, t + 0.6, 14)
      tl.fromTo(shine, { left: '-35%' }, { left: '110%', duration: 0.9, ease: 'power2.inOut' }, t + 1.4)
    }
    tl.set(rows, { opacity: 0 }, 0)
    rows.forEach((r, i) => {
      const at = sl[i].at + (ticket && i === 0 ? 0.9 : 0)
      tl.fromTo(r, { opacity: 0, x: 60 }, { opacity: 1, x: 0, duration: 0.7, ease: 'expo.out' }, at)
      tl.fromTo(r.querySelector('.ri'), { scale: 0, rotation: -40 }, { scale: 1, rotation: 0, duration: 0.55, ease: 'back.out(2.2)' }, at + 0.1)
      const ck = r.querySelector('.ck')
      tl.to(ck, { backgroundColor: '#3f7a4a', borderColor: '#3f7a4a', duration: 0.3 }, at + Math.min(1.4, sl[i].dur * 0.6))
      tl.fromTo(ck.querySelector('.ic'), { scale: 0 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' }, at + Math.min(1.4, sl[i].dur * 0.6))
      ctx.cue(at, 'pop', 0.7)
      ctx.cue(at + Math.min(1.4, sl[i].dur * 0.6), 'tick')
    })
  },
}
