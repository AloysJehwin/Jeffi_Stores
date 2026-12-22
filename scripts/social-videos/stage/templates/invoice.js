// A GST document building line by line (invoice, quote, receipt or packing slip): lines, the CGST/SGST split, IGST across states, share.
import { el, esc, icon, inr, slots, hook, captions, countUp, offset } from '../kit.js'
import { fit, camera, qr, tap, press } from '../ui.js'

const css = `
.iv { position: absolute; inset: 0; padding: 46px 48px; border-radius: 26px; background: var(--paper); color: var(--band); }
.iv-top { display: flex; justify-content: space-between; align-items: flex-start; }
.iv-seller { font: 650 38px/1.05 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.015em; max-width: 430px; }
.iv-sub { margin-top: 10px; display: grid; gap: 7px; }
.iv-sub i { display: block; height: 10px; width: 220px; border-radius: 5px; background: #efe5d3; }
.iv-meta { display: flex; gap: 60px; margin: 34px 0 26px; padding: 18px 0; border-top: 2px solid #f0e6d4; border-bottom: 2px solid #f0e6d4; }
.iv-meta small { display: block; font: 700 14px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: #a08876; margin-bottom: 8px; }
.iv-meta b { font: 650 21px/1 var(--sans); }
.iv-row { display: grid; grid-template-columns: 1fr 110px 70px 150px; align-items: center; height: 64px; font: 560 21px/1.2 var(--sans); border-bottom: 1.5px solid #f3ebdd; }
.iv-row.hd { height: 40px; font: 700 14px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: #a08876; }
.iv-row .r { text-align: right; }
.iv-row .hsn { font: 600 18px/1 var(--sans); color: #8a6c5e; letter-spacing: .04em; }
.iv-sums { margin-top: 18px; margin-left: auto; width: 400px; }
.iv-sum { position: relative; isolation: isolate; display: flex; justify-content: space-between; align-items: center; height: 46px; overflow: hidden; font: 560 20px/1 var(--sans); color: #6b4a45; }
.iv-sum b { color: var(--band); font-weight: 700; }
.iv-sum .tag { margin-left: 8px; padding: 4px 8px; border-radius: 8px; background: var(--gold-soft); color: var(--gold-deep); font: 750 14px/1 var(--sans); }
.iv-sum .hl { position: absolute; inset: 4px -12px; border-radius: 10px; background: rgba(201, 162, 78, .18); transform-origin: 0 50%; z-index: -1; }
.iv-total { display: flex; justify-content: space-between; align-items: baseline; margin-top: 10px; padding-top: 16px; border-top: 2.5px solid var(--band); }
.iv-total span { font: 700 16px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: #a08876; }
.iv-total b { font: 680 44px/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--burgundy); }
.iv-toggle { position: absolute; right: 48px; display: flex; padding: 5px; border-radius: 99px; background: #f3ebdd; font: 650 15px/1 var(--sans); }
.iv-toggle span { position: relative; z-index: 1; padding: 10px 16px; color: #6b4a45; }
.iv-toggle .knob { position: absolute; top: 5px; bottom: 5px; left: 5px; border-radius: 99px; background: var(--band); }
.iv-foot { position: absolute; left: 48px; right: 48px; bottom: 44px; display: flex; align-items: center; gap: 26px; }
.iv-acts { flex: 1; display: grid; gap: 12px; }
.iv-acts .btn { height: 58px; font-size: 19px; }
.iv-acts .btn .ic { width: 22px; height: 22px; }
.iv-qr { width: 190px; text-align: center; font: 650 14px/1.3 var(--sans); color: #6b4a45; }
.iv-qr .qrbox { width: 170px; height: 170px; margin: 0 auto 8px; padding: 8px; border-radius: 16px; background: #fff; border: 2px solid #efe5d3; overflow: hidden; }
.iv-qr svg { width: 100%; height: 100%; display: block; }
`

const money = v => inr(v, 2)

// How each document names itself. Only the invoice PDF carries a pay QR; quotations, receipts and slips have none.
const KINDS = {
  invoice: { label: 'Invoice', no: 'INV', send: 'Email invoice', qr: true },
  Quotation: { label: 'Quote', no: 'QT', send: 'Email quote' },
  Receipt: { label: 'Receipt', no: 'CS', send: 'Email receipt' },
  'Packing slip': { label: 'Packing slip', no: 'PS', to: 'For', send: 'Email slip' },
}

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const W = 780, H = 1120
    const f = fit(L.visual, W, H, { zoom: 1.5, max: 1.25 })
    const cam = camera(ctx, f)
    const doc = el('div', 'iv shadow', f.design)
    tl.fromTo(f.design, { y: 140, rotation: -3, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    ctx.cue(2.15, 'paper')

    const top = el('div', 'iv-top', doc)
    el('div', '', top, `<div class="iv-seller">${esc(data.seller)}</div><div class="iv-sub"><i></i><i style="width:160px"></i></div>`)
    el('span', 'pill brand', top, esc(data.doc || 'Tax invoice'))
    const kind = KINDS[data.doc] || KINDS.invoice
    const docNo = `${kind.no}-${String(400 + Math.floor(ctx.rand() * 500)).padStart(4, '0')}`
    el('div', 'iv-meta', doc, `<div><small>${kind.label}</small><b>${docNo}</b></div><div><small>${kind.to || 'Bill to'}</small><b>${esc(data.buyer)}</b></div>`)
    const hd = el('div', 'iv-row hd', doc, '<span>Item</span><span>HSN</span><span>Qty</span><span class="r">Amount</span>')
    const items = data.items || []
    const rows = items.map(it => {
      const r = el('div', 'iv-row', doc, `<span>${esc(it.name)}</span><span class="hsn">${esc(it.hsn)}</span><span>${it.qty}</span><span class="r"></span>`)
      return { r, amt: r.querySelector('.r'), v: it.qty * it.rate }
    })
    let sub = rows.reduce((a, r) => a + r.v, 0)
    const sums = el('div', 'iv-sums', doc)
    const line = (label, tag) => {
      const s = el('div', 'iv-sum', sums, `<span>${esc(label)}${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</span><b></b>`)
      el('span', 'hl', s)
      return { s, b: s.querySelector('b'), hl: s.querySelector('.hl') }
    }
    const subRow = line('Subtotal')
    let disc = null
    if (data.discount) {
      disc = line(data.discount.label, `${data.discount.pct}%`)
      disc.v = Math.round(sub * data.discount.pct) / 100
      sub -= disc.v
    }
    const rate = data.gst || 18
    const tax = Math.round(sub * rate) / 100
    const cg = line('CGST', `${rate / 2}%`), sg = line('SGST', `${rate / 2}%`), ig = line('IGST', `${rate}%`)
    const total = el('div', 'iv-total', sums, '<span>Total</span><b></b>')
    const totalB = total.querySelector('b')

    const foot = el('div', 'iv-foot', doc)
    const acts = el('div', 'iv-acts', foot)
    const pdf = el('div', 'btn', acts, `${icon('download')}<span>Download PDF</span>`)
    const mail = el('div', 'btn ghost', acts, `${icon('mail')}<span>${kind.send}</span>`)
    const qrBox = kind.qr ? el('div', 'iv-qr', foot, `<div class="qrbox">${qr(ctx.rand)}</div>Scan to pay with UPI`) : null
    const shareIn = [pdf, mail, qrBox].filter(Boolean)

    let tog = null
    if (data.interstate) {
      tog = el('div', 'iv-toggle', doc, '<i class="knob"></i><span>Same state</span><span>Other state</span>')
      tog.style.top = offset(sums, doc).y - 4 + 'px'
      tog.style.left = '48px'
      tog.style.right = 'auto'
    }

    // Initial state
    tl.set(rows.map(r => r.r), { opacity: 0, x: -40 }, 0)
    tl.set([subRow.s, cg.s, sg.s, total, ...(disc ? [disc.s] : [])], { opacity: 0 }, 0)
    tl.set(ig.s, { height: 0, opacity: 0 }, 0)
    tl.set([cg.hl, sg.hl, ig.hl, subRow.hl], { scaleX: 0 }, 0)
    tl.set(shareIn, { opacity: 0, y: 24 }, 0)
    if (tog) tl.set(tog, { opacity: 0 }, 0)
    rows.forEach(r => { r.amt.textContent = money(0) })
    cam.set(300)

    const yOf = n => offset(n, doc).cy
    const bottom = n => offset(n, doc).y + n.offsetHeight
    // Keep the column header clear of the top fade, unless that would push `low` under the bottom one.
    const keep = (y, low) => Math.max(Math.min(y, offset(hd, doc).y + cam.view * 0.4), low - cam.view * 0.4)
    const kn = tog && tog.querySelector('.knob'), sp = tog && tog.querySelectorAll('span')
    if (kn) { kn.style.width = sp[0].offsetWidth + 'px'; sp[0].style.color = '#f9f2e6' }

    const ph = data.interstate ? ['lines', 'split', 'igst', 'share'] : ['lines', 'split', 'total', 'share']
    const phases = beats.length >= 4 ? ph : [ph[0], ph[1], ph[3]]
    phases.forEach((p, i) => {
      const { at, dur } = sl[i]
      if (p === 'lines') {
        cam.to(keep(yOf(rows[Math.floor(rows.length / 2)].r), bottom(subRow.s)), at - 0.2)
        rows.forEach((r, j) => {
          const t = at + 0.15 + j * Math.min(0.45, (dur - 1) / rows.length)
          tl.to(r.r, { opacity: 1, x: 0, duration: 0.6, ease: 'expo.out' }, t)
          countUp(ctx, r.amt, { to: r.v, at: t + 0.1, dur: 0.8, fmt: money })
          ctx.cue(t, 'tick')
        })
        const tS = at + dur * 0.78
        tl.to(subRow.s, { opacity: 1, duration: 0.4 }, tS)
        countUp(ctx, subRow.b, { to: rows.reduce((a, r) => a + r.v, 0), at: tS, dur: 0.7, fmt: money })
        if (disc) {
          tl.to(disc.s, { opacity: 1, duration: 0.4 }, tS + 0.25)
          countUp(ctx, disc.b, { to: disc.v, at: tS + 0.25, dur: 0.6, fmt: v => '−' + money(v) })
        }
      }
      if (p === 'split') {
        cam.to(keep(yOf(sums), bottom(total)), at - 0.2)
        tl.to([cg.s, sg.s], { opacity: 1, duration: 0.45, stagger: 0.15 }, at + 0.25)
        tl.to([cg.hl, sg.hl], { scaleX: 1, duration: 0.6, stagger: 0.15, ease: 'power3.inOut' }, at + 0.3)
        countUp(ctx, cg.b, { to: tax / 2, at: at + 0.35, dur: 0.9, fmt: money })
        countUp(ctx, sg.b, { to: tax / 2, at: at + 0.5, dur: 0.9, fmt: money })
        tl.to(total, { opacity: 1, duration: 0.4 }, at + 0.8)
        countUp(ctx, totalB, { to: sub + tax, from: sub, at: at + 0.85, dur: 1.1, fmt: money })
        ctx.cue(at + 0.3, 'tick'); ctx.cue(at + 0.45, 'tick')
        if (tog) tl.to(tog, { opacity: 1, duration: 0.4 }, at + 0.4)
        if (tog && phases.length === 3) igst(at + dur * 0.62)
      }
      if (p === 'igst') igst(at + 0.2)
      if (p === 'total') {
        tl.fromTo(total, { scale: 1 }, { scale: 1.06, duration: 0.3, ease: 'power2.out', yoyo: true, repeat: 1, transformOrigin: '100% 50%' }, at + 0.3)
        tl.to(subRow.hl, { scaleX: 1, duration: 0.5, ease: 'power3.inOut' }, at + 0.2)
      }
      if (p === 'share') {
        cam.to(H - 140, at - 0.2)
        tl.to(shareIn, { opacity: 1, y: 0, duration: 0.6, stagger: 0.12, ease: 'expo.out' }, at + 0.2)
        const b = offset(pdf, doc)
        tap(ctx, doc, b.cx, b.cy, at + dur * 0.55)
        press(ctx, pdf, at + dur * 0.55)
        ctx.cue(at + 0.2, 'pop')
      }
    })

    function igst(t) {
      tl.to(kn, { x: sp[1].offsetLeft - 5, width: sp[1].offsetWidth, duration: 0.5, ease: 'expo.inOut' }, t)
      tl.to(sp[0], { color: '#6b4a45', duration: 0.3 }, t)
      tl.to(sp[1], { color: '#f9f2e6', duration: 0.3 }, t + 0.1)
      tl.to([cg.s, sg.s], { height: 0, opacity: 0, duration: 0.5, ease: 'power3.inOut' }, t + 0.3)
      tl.to(ig.s, { height: 46, opacity: 1, duration: 0.5, ease: 'power3.inOut' }, t + 0.35)
      tl.to(ig.hl, { scaleX: 1, duration: 0.6, ease: 'power3.inOut' }, t + 0.6)
      countUp(ctx, ig.b, { to: tax, at: t + 0.4, dur: 0.9, fmt: money })
      ctx.cue(t, 'swipe')
    }
  },
}
