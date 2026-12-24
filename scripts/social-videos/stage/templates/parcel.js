// A shipment: the 4x6 label prints, the parcel is picked up, travels the route and is delivered.
import { el, esc, icon, slots, hook, captions } from '../kit.js'
import { fit, barcode, qr, burst } from '../ui.js'

const css = `
.pc { position: absolute; inset: 0; border-radius: 32px; overflow: hidden; background: var(--paper); }
.pc-map { position: absolute; left: 0; right: 0; top: 0; height: 560px; background: #f3ebdd; overflow: hidden; }
.pc-map .grid { position: absolute; inset: 0; background-image: radial-gradient(rgba(123, 30, 58, .13) 1.6px, transparent 1.8px); background-size: 26px 26px; }
.pc-land { position: absolute; border-radius: 58% 42% 52% 48% / 46% 56% 44% 54%; background: #ecdcbf; }
.pc-map svg { position: absolute; inset: 0; overflow: visible; }
.pc-pin { position: absolute; width: 0; height: 0; }
.pc-pin .pm { position: absolute; left: -24px; top: -58px; width: 48px; height: 58px; color: var(--burgundy); }
.pc-pin .pm svg { position: static; width: 100%; height: 100%; }
.pc-pin .pd { position: absolute; left: -9px; top: -9px; width: 18px; height: 18px; border-radius: 50%; background: rgba(123, 30, 58, .22); }
.pc-pin .pl { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); padding: 9px 14px; border-radius: 12px; background: var(--band); color: var(--frame); font: 700 19px/1 var(--sans); white-space: nowrap; }
.pc-parcel { position: absolute; left: 0; top: 0; width: 78px; height: 78px; margin: -39px 0 0 -39px; border-radius: 50%; background: var(--burgundy); color: var(--gold-light); border: 4px solid var(--paper); display: flex; align-items: center; justify-content: center; z-index: 4; }
.pc-parcel .ic { width: 36px; height: 36px; }
.pc-steps { position: absolute; left: 0; right: 0; top: 560px; bottom: 0; padding: 30px 44px; }
.pc-step { position: relative; display: flex; align-items: center; gap: 22px; height: 96px; font: 600 27px/1 var(--sans); color: #b9a596; }
.pc-step .sd { position: relative; z-index: 1; width: 56px; height: 56px; border-radius: 50%; background: #f3ebdd; color: #b9a596; display: flex; align-items: center; justify-content: center; flex: none; }
.pc-step .sd .ic { width: 26px; height: 26px; }
.pc-step .sm { margin-left: auto; font: 600 19px/1 var(--sans); color: #a08876; }
.pc-line { position: absolute; left: 72px; width: 5px; margin-left: -2.5px; background: #efe5d3; border-radius: 3px; }
.pc-line i { position: absolute; inset: 0; background: var(--gold); border-radius: 3px; transform-origin: 50% 0; }
.pc-label { position: absolute; left: 50%; top: 40px; width: 340px; height: 510px; margin-left: -170px; padding: 20px; border-radius: 10px; background: #fff; border: 2px solid #2a1016; color: #2a1016; z-index: 8; display: flex; flex-direction: column; gap: 12px; }
.pc-label .lc { display: flex; justify-content: space-between; align-items: center; padding-bottom: 10px; border-bottom: 2px solid #2a1016; font: 800 26px/1 var(--sans); letter-spacing: .02em; }
.pc-label .lc span { font: 700 15px/1 var(--sans); padding: 6px 8px; border: 2px solid #2a1016; border-radius: 6px; }
.pc-label .bc { height: 92px; }
.pc-label .bc svg { width: 100%; height: 100%; }
.pc-label .awb { font: 700 17px/1 var(--sans); letter-spacing: .14em; text-align: center; }
.pc-label .ad { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font: 600 15px/1.35 var(--sans); }
.pc-label .ad small { display: block; font: 800 12px/1 var(--sans); letter-spacing: .14em; color: #6b4a45; margin-bottom: 4px; }
.pc-label .ad b { font: 750 21px/1.2 var(--sans); }
.pc-label .lf { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; font: 700 18px/1.3 var(--sans); }
.pc-label .lf .q { width: 96px; height: 96px; }
.pc-label .lf .q svg { width: 100%; height: 100%; }
`

const PIN = '<svg viewBox="0 0 24 29"><path d="M12 28C12 28 22 17.5 22 10.5A10 10 0 0 0 2 10.5C2 17.5 12 28 12 28Z" fill="currentColor"/><circle cx="12" cy="10.5" r="4" fill="#fffdf8"/></svg>'
const STEPS = [['file-text', 'Label created'], ['package', 'Picked up'], ['truck', 'In transit'], ['package-check', 'Delivered']]

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const W = 860, H = 1010
    const { design } = fit(L.visual, W, H, { max: 1.2 })
    const card = el('div', 'pc shadow', design)
    tl.fromTo(design, { y: 140, opacity: 0 }, { y: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)

    const map = el('div', 'pc-map', card)
    el('div', 'grid', map)
    ;[[-80, 60, 420], [520, 280, 460], [300, -140, 300]].forEach(([x, y, s]) => {
      const b = el('div', 'pc-land', map)
      Object.assign(b.style, { left: x + 'px', top: y + 'px', width: s + 'px', height: s * 0.8 + 'px' })
    })
    const A = { x: 190, y: 400 }, B = { x: 670, y: 190 }
    const C = { x: 330, y: 70 }
    const d = `M${A.x} ${A.y} Q ${C.x} ${C.y} ${B.x} ${B.y}`
    const svg = el('div', '', map, `<svg width="${W}" height="560" viewBox="0 0 ${W} 560"><path d="${d}" fill="none" stroke="rgba(123,30,58,.25)" stroke-width="5" stroke-dasharray="2 14" stroke-linecap="round"/><path class="rt" d="${d}" fill="none" stroke="#7b1e3a" stroke-width="7" stroke-linecap="round"/></svg>`)
    const route = svg.querySelector('.rt')
    const pin = (p, name) => {
      const n = el('div', 'pc-pin', map, `<span class="pd"></span><span class="pm">${PIN}</span><span class="pl">${esc(name)}</span>`)
      Object.assign(n.style, { left: p.x + 'px', top: p.y + 'px' })
      return n
    }
    const pa = pin(A, data.from), pb = pin(B, data.to)
    const parcel = el('div', 'pc-parcel', map, icon('package'))

    const stepsEl = el('div', 'pc-steps', card)
    const line = el('div', 'pc-line', stepsEl, '<i></i>')
    const steps = STEPS.map(([ic, t], i) => el('div', 'pc-step', stepsEl, `<span class="sd">${icon(ic)}</span><span>${t}</span>${i === 0 ? `<span class="sm">${esc(data.carrier)}</span>` : ''}`))
    const top0 = steps[0].offsetTop + 48, top3 = steps[3].offsetTop + 48
    Object.assign(line.style, { top: top0 + 'px', height: top3 - top0 + 'px' })
    const fill = line.querySelector('i')

    const awb = Array.from({ length: 12 }, () => Math.floor(rand() * 10)).join('')
    const label = el('div', 'pc-label', card, `
      <div class="lc">${esc(data.carrier)}<span>${esc(data.cod ? 'COD' : 'PREPAID')}</span></div>
      <div class="bc">${barcode(rand, 60)}</div><div class="awb">AWB ${awb}</div>
      <div class="ad"><div><small>FROM</small><b>${esc(data.from)}</b></div><div><small>TO</small><b>${esc(data.to)}</b></div></div>
      <div class="lf"><span>Order ${esc(data.order)}<br>4x6 label</span><span class="q">${qr(rand, 21)}</span></div>`)

    tl.set([pa, pb], { opacity: 0 }, 0)
    tl.set(parcel, { x: A.x, y: A.y, scale: 0 }, 0)
    tl.set(fill, { scaleY: 0 }, 0)
    tl.set(route, { opacity: 1 }, 0)
    const len = route.getTotalLength()
    route.style.strokeDasharray = `${len} ${len}`
    tl.set(route, { strokeDashoffset: len }, 0)

    const light = (i, t) => {
      const sd = steps[i].querySelector('.sd')
      tl.to(sd, { backgroundColor: i === 3 ? '#3f7a4a' : '#7b1e3a', color: '#f4dfa6', duration: 0.35 }, t)
      tl.fromTo(sd, { scale: 0.7 }, { scale: 1, duration: 0.5, ease: 'back.out(2.5)', immediateRender: false }, t)
      tl.to(steps[i], { color: '#2a1016', duration: 0.35 }, t)
      if (i > 0) tl.to(fill, { scaleY: i / 3, duration: 0.6, ease: 'power3.inOut' }, t - 0.3)
      ctx.cue(t, 'pop', 0.7)
    }
    const phases = beats.length >= 4 ? ['label', 'pickup', 'transit', 'delivered'] : ['label', 'transit', 'delivered']
    phases.forEach((p, i) => {
      const { at, dur } = sl[i]
      if (p === 'label') {
        tl.fromTo(label, { scale: 0.5, rotation: -8, opacity: 0, y: 80 }, { scale: 1, rotation: -2, opacity: 1, y: 0, duration: 0.8, ease: 'back.out(1.5)' }, at)
        tl.fromTo(label.querySelector('.bc'), { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.7, ease: 'power2.inOut' }, at + 0.4)
        ctx.cue(at + 0.3, 'print')
        light(0, at + 0.5)
        const tOut = at + dur * 0.78
        tl.to(label, { scale: 0.12, x: A.x - W / 2, y: A.y - 40 - 295, rotation: 0, opacity: 0, duration: 0.7, ease: 'expo.inOut' }, tOut)
        tl.to(pa, { opacity: 1, duration: 0.3 }, tOut + 0.3)
        tl.fromTo(pa.querySelector('.pm'), { y: -60 }, { y: 0, duration: 0.6, ease: 'bounce.out' }, tOut + 0.3)
        tl.to(parcel, { scale: 1, duration: 0.45, ease: 'back.out(2.5)' }, tOut + 0.55)
      }
      if (p === 'pickup') {
        light(1, at + 0.3)
        tl.fromTo(parcel, { rotation: 0 }, { rotation: 12, duration: 0.15, yoyo: true, repeat: 3, ease: 'sine.inOut' }, at + 0.35)
        tl.fromTo(pa.querySelector('.pd'), { scale: 1, opacity: 1 }, { scale: 4, opacity: 0, duration: 0.9, ease: 'power2.out' }, at + 0.3)
      }
      if (p === 'transit') {
        if (phases.length === 3) light(1, at + 0.1)
        light(2, at + 0.3)
        const t = at + 0.35, span = Math.min(2.2, dur - 0.6)
        tl.to(pb, { opacity: 1, duration: 0.3 }, t)
        tl.fromTo(pb.querySelector('.pm'), { y: -60 }, { y: 0, duration: 0.6, ease: 'bounce.out' }, t)
        tl.to(route, { strokeDashoffset: 0, duration: span, ease: 'power2.inOut' }, t)
        const o = { p: 0 }
        tl.to(o, { p: 1, duration: span, ease: 'power2.inOut', onUpdate: () => {
          const q = route.getPointAtLength(o.p * len)
          const q2 = route.getPointAtLength(Math.min(len, o.p * len + 2))
          window.gsap.set(parcel, { x: q.x, y: q.y, rotation: Math.atan2(q2.y - q.y, q2.x - q.x) * 18 / Math.PI })
        } }, t)
        ctx.cue(t, 'whoosh', 0.7)
      }
      if (p === 'delivered') {
        light(3, at + 0.3)
        const sw = parcel.querySelector('.ic')
        tl.to(parcel, { backgroundColor: '#3f7a4a', duration: 0.3 }, at + 0.3)
        tl.fromTo(sw, { scale: 1 }, { scale: 1.25, duration: 0.2, yoyo: true, repeat: 1, ease: 'power2.out' }, at + 0.3)
        burst(ctx, map, B.x, B.y, at + 0.35, { r: 120 })
        ctx.cue(at + 0.35, 'success')
      }
    })
  },
}
