// A phone shopping a store: browse, product, checkout, order placed.
import { el, esc, icon, inr, slots, hook, captions, offset } from '../kit.js'
import { fit, phone, art, kindCats, tap, press, burst, toast } from '../ui.js'

const css = `
.sf-pg { position: absolute; inset: 0; padding: 56px 18px 0; background: var(--paper); }
.sf-url { display: flex; align-items: center; justify-content: center; gap: 7px; height: 36px; margin: 0 22px 14px; border-radius: 12px; background: #f3ead9; font: 560 15px/1 var(--sans); color: #6b4a45; }
.sf-url .ic { width: 14px; height: 14px; color: var(--sage-deep); }
.sf-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.sf-name { font: 650 30px/1 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.01em; color: var(--band); }
.sf-cart { position: relative; width: 46px; height: 46px; border-radius: 14px; background: var(--rose); color: var(--burgundy); display: flex; align-items: center; justify-content: center; }
.sf-cart .ic { width: 24px; height: 24px; }
.sf-badge { position: absolute; top: -6px; right: -6px; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; background: var(--burgundy); color: #fff; font: 800 13px/22px var(--sans); text-align: center; }
.sf-search { display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 16px; border-radius: 14px; border: 1.5px solid #eadcc4; color: #9b8478; font: 500 16px/1 var(--sans); margin-bottom: 14px; }
.sf-search .ic { width: 19px; height: 19px; }
.sf-chips { display: flex; gap: 8px; margin-bottom: 16px; }
.sf-chip { padding: 9px 15px; border-radius: 99px; background: #f3ead9; font: 600 14px/1 var(--sans); color: #6b4a45; white-space: nowrap; }
.sf-chip.on { background: var(--band); color: var(--frame); }
.sf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.sf-card { border-radius: 20px; background: #fff; padding: 8px 8px 12px; box-shadow: 0 1px 0 rgba(42,16,22,.05), 0 10px 22px -14px rgba(42,16,22,.35); }
.sf-card .art { height: 150px; border-radius: 14px; }
.sf-card .pn { margin: 10px 4px 4px; font: 600 15px/1.25 var(--sans); color: var(--band); height: 38px; overflow: hidden; }
.sf-card .pp { margin: 0 4px; font: 750 17px/1 var(--sans); color: var(--burgundy); }
.sf-back { display: flex; align-items: center; gap: 6px; font: 600 16px/1 var(--sans); color: #6b4a45; margin-bottom: 14px; }
.sf-back .ic { width: 20px; height: 20px; transform: rotate(180deg); }
.sf-hero { height: 330px; border-radius: 26px; }
.sf-pname { margin-top: 20px; font: 650 30px/1.12 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.sf-pprice { margin-top: 10px; font: 780 26px/1 var(--sans); color: var(--burgundy); }
.sf-lines { margin-top: 18px; display: grid; gap: 10px; }
.sf-lines i { display: block; height: 12px; border-radius: 6px; background: #efe5d3; }
.sf-cta { position: absolute; left: 18px; right: 18px; bottom: 30px; }
.sf-cta .btn { height: 62px; font-size: 20px; }
.sf-cta .b2 { position: absolute; inset: 0; background: var(--sage-deep); }
.sf-dim { position: absolute; inset: 0; background: rgba(29, 10, 15, .45); z-index: 20; }
.sf-sheet { position: absolute; left: 0; right: 0; bottom: 0; padding: 26px 20px 30px; border-radius: 30px 30px 0 0; background: var(--paper); z-index: 21; }
.sf-sheet h4 { font: 650 26px/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.sf-total { display: flex; justify-content: space-between; margin: 14px 0 16px; font: 600 17px/1 var(--sans); color: #6b4a45; }
.sf-total b { color: var(--band); font-weight: 800; }
.sf-opt { position: relative; display: flex; align-items: center; gap: 14px; height: 64px; padding: 0 16px; margin-bottom: 10px; border-radius: 16px; border: 2px solid #eadcc4; font: 620 18px/1 var(--sans); color: var(--band); }
.sf-opt .ic { width: 24px; height: 24px; color: var(--burgundy); }
.sf-opt .rd { margin-left: auto; width: 24px; height: 24px; border-radius: 50%; border: 2px solid #cbb89a; display: flex; align-items: center; justify-content: center; }
.sf-opt .rd i { width: 12px; height: 12px; border-radius: 50%; background: var(--burgundy); }
.sf-opt .ring { position: absolute; inset: -2px; border-radius: 16px; border: 2.5px solid var(--burgundy); }
.sf-sheet .btn { margin-top: 8px; height: 60px; }
.sf-done { display: flex; flex-direction: column; align-items: center; text-align: center; padding-top: 170px; }
.sf-ok { width: 150px; height: 150px; border-radius: 50%; background: var(--burgundy); display: flex; align-items: center; justify-content: center; }
.sf-ok svg { width: 78px; height: 78px; }
.sf-done h3 { margin-top: 30px; font: 650 38px/1.05 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.sf-done p { margin-top: 12px; font: 560 18px/1.4 var(--sans); color: #6b4a45; }
.sf-done .sum { margin-top: 26px; width: 100%; display: flex; align-items: center; gap: 14px; padding: 14px; border-radius: 18px; background: #fff; text-align: left; }
.sf-done .sum .art { width: 64px; height: 64px; border-radius: 12px; flex: none; }
.sf-done .sum b { display: block; font: 650 16px/1.2 var(--sans); color: var(--band); }
.sf-done .sum span { font: 700 16px/1.6 var(--sans); color: var(--burgundy); }
`

const PAY = [['upi', 'qr-code', 'UPI'], ['card', 'credit-card', 'Cards'], ['net', 'landmark', 'Netbanking'], ['cod', 'banknote', 'Cash on delivery']]

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const { design } = fit(L.visual, 410, 870, { max: 1.3 })
    const { scr } = phone(design)
    tl.fromTo(design, { y: 160, rotation: 5, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    ctx.cue(2.15, 'whoosh', 0.6)

    const products = data.products || []
    const p0 = products[0] || { name: 'Product', price: 499 }
    const orderNo = 1000 + Math.floor(ctx.rand() * 9000)

    // Browse
    const browse = el('div', 'sf-pg', scr)
    el('div', 'sf-url', browse, `${icon('lock')}<span>${esc(data.slug || 'yourstore')}.jeffistores.in</span>`)
    const head = el('div', 'sf-head', browse, `<div class="sf-name">${esc(data.store || 'Your store')}</div>`)
    const cart = el('div', 'sf-cart', head, icon('shopping-bag'))
    el('div', 'sf-search', browse, `${icon('search')}<span>Search products</span>`)
    const chips = el('div', 'sf-chips', browse)
    const chipEls = ['All', ...kindCats(data.kind)].map((c, i) => el('span', 'sf-chip' + (i ? '' : ' on'), chips, esc(c)))
    const grid = el('div', 'sf-grid', browse)
    const cards = products.slice(0, 4).map((p, i) => {
      const c = el('div', 'sf-card', grid)
      art(c, data.kind, i)
      el('div', 'pn', c, esc(p.name))
      el('div', 'pp', c, inr(p.price))
      return c
    })

    // Product page
    const pdp = el('div', 'sf-pg', scr)
    el('div', 'sf-back', pdp, `${icon('chevron-right')}<span>${esc(data.store || 'Back')}</span>`)
    const pcart = el('div', 'sf-cart', pdp, icon('shopping-bag'))
    Object.assign(pcart.style, { position: 'absolute', right: '18px', top: '52px' })
    const badge = el('span', 'sf-badge', pcart, '1')
    art(pdp, data.kind, 0, 'sf-hero')
    el('div', 'sf-pname', pdp, esc(p0.name))
    el('div', 'sf-pprice', pdp, inr(p0.price))
    el('div', 'sf-lines', pdp, '<i></i><i style="width:86%"></i><i style="width:62%"></i>')
    const ctaBox = el('div', 'sf-cta', pdp)
    const addBtn = el('div', 'btn', ctaBox, `${icon('shopping-cart')}<span>Add to cart</span>`)
    const added = el('div', 'btn b2', ctaBox, `${icon('check')}<span>Added to cart</span>`)

    // Checkout sheet
    const dim = el('div', 'sf-dim', scr)
    const sheet = el('div', 'sf-sheet', scr)
    el('h4', '', sheet, 'Checkout')
    el('div', 'sf-total', sheet, `<span>Total</span><b>${inr(p0.price)}</b>`)
    const pick = data.pay || 'upi'
    const opts = PAY.map(([k, ic, label]) => {
      const o = el('div', 'sf-opt', sheet, `${icon(ic)}<span>${label}</span><span class="rd"><i></i></span>`)
      return { k, o, dot: o.querySelector('.rd i') }
    })
    const placeBtn = el('div', 'btn', sheet, pick === 'cod' ? 'Place order' : `Pay ${inr(p0.price)}`)

    // Order placed
    const done = el('div', 'sf-pg sf-done', scr)
    const ok = el('div', 'sf-ok', done, '<svg viewBox="0 0 24 24" fill="none" stroke="#f4dfa6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>')
    const h3 = el('h3', '', done, 'Order placed')
    const pl = el('p', '', done, `Order #${orderNo}`)
    const sum = el('div', 'sum', done)
    art(sum, data.kind, 0)
    el('div', '', sum, `<b>${esc(p0.name)}</b><span>${inr(p0.price)}</span>`)

    tl.set([pdp, done], { xPercent: 100 }, 0)
    tl.set([dim], { opacity: 0 }, 0)
    tl.set(sheet, { yPercent: 105 }, 0)
    tl.set(added, { opacity: 0 }, 0)
    tl.set(badge, { scale: 0 }, 0)
    opts.forEach(o => tl.set(o.dot, { scale: 0 }, 0))

    const phases = beats.length >= 4 ? ['browse', 'pdp', 'pay', 'done'] : ['browse', 'buy', 'done']
    phases.forEach((ph, i) => {
      const { at, dur } = sl[i]
      if (ph === 'browse') {
        tl.fromTo(chipEls, { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.5, stagger: 0.05, ease: 'power3.out' }, 2.4)
        tl.fromTo(cards, { opacity: 0, y: 50, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.7, stagger: 0.09, ease: 'expo.out' }, 2.5)
        tl.to(chipEls[0], { backgroundColor: '#f3ead9', color: '#6b4a45', duration: 0.3 }, at + dur * 0.35)
        tl.to(chipEls[1], { backgroundColor: '#2a1016', color: '#f9f2e6', duration: 0.3 }, at + dur * 0.35)
        const c0 = offset(cards[0], scr)
        tap(ctx, scr, c0.cx, c0.cy, at + dur * 0.75)
        press(ctx, cards[0], at + dur * 0.75)
      }
      const pdpIn = ph === 'pdp' || ph === 'buy'
      if (pdpIn) {
        tl.to(browse, { xPercent: -30, opacity: 0.4, duration: 0.7, ease: 'expo.inOut' }, at)
        tl.to(pdp, { xPercent: 0, duration: 0.7, ease: 'expo.inOut' }, at)
        ctx.cue(at, 'swipe')
        const tAdd = at + dur * (ph === 'buy' ? 0.3 : 0.5)
        const b = offset(addBtn, scr)
        tap(ctx, scr, b.cx, b.cy, tAdd)
        press(ctx, ctaBox, tAdd)
        tl.to(added, { opacity: 1, duration: 0.25 }, tAdd + 0.1)
        tl.to(badge, { scale: 1, duration: 0.45, ease: 'back.out(3)' }, tAdd + 0.2)
        ctx.cue(tAdd + 0.2, 'pop')
      }
      if (ph === 'pay' || ph === 'buy') {
        const t = ph === 'buy' ? at + dur * 0.48 : at
        const span = ph === 'buy' ? dur * 0.52 : dur
        tl.to(dim, { opacity: 1, duration: 0.4 }, t)
        tl.to(sheet, { yPercent: 0, duration: 0.7, ease: 'expo.out' }, t)
        tl.fromTo(opts.map(o => o.o), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.06, ease: 'power3.out' }, t + 0.2)
        ctx.cue(t, 'swipe')
        const chosen = opts.find(o => o.k === pick) || opts[0]
        const tPick = t + span * 0.42
        const c = offset(chosen.o, scr)
        tap(ctx, scr, c.x + c.w - 40, c.cy, tPick)
        tl.to(chosen.dot, { scale: 1, duration: 0.35, ease: 'back.out(3)' }, tPick + 0.05)
        const ring = el('span', 'ring', chosen.o)
        tl.fromTo(ring, { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.3 }, tPick + 0.05)
        const tPlace = t + span * 0.78
        const pb = offset(placeBtn, scr)
        tap(ctx, scr, pb.cx, pb.cy, tPlace)
        press(ctx, placeBtn, tPlace)
      }
      if (ph === 'done') {
        tl.to(sheet, { yPercent: 105, duration: 0.5, ease: 'power3.in' }, at)
        tl.to(dim, { opacity: 0, duration: 0.4 }, at + 0.2)
        tl.to(done, { xPercent: 0, duration: 0.7, ease: 'expo.inOut' }, at + 0.15)
        tl.fromTo(ok, { scale: 0, rotation: -30 }, { scale: 1, rotation: 0, duration: 0.7, ease: 'back.out(2)' }, at + 0.55)
        const path = ok.querySelector('path')
        const len = 22
        path.style.strokeDasharray = `${len} ${len}`
        tl.fromTo(path, { strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out' }, at + 0.85)
        const o = offset(ok, scr)
        burst(ctx, scr, o.cx, o.cy, at + 0.8, { r: 170 })
        ctx.cue(at + 0.8, 'success')
        tl.fromTo([h3, pl, sum], { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.1, ease: 'power3.out' }, at + 0.95)
        toast(ctx, scr, { ic: 'message-circle', title: 'Order update', sub: `Order #${orderNo} is confirmed` }, at + dur * 0.55, 0)
      }
    })
  },
}
