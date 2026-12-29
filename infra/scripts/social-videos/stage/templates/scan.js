// A phone camera scans a slip, label or shelf; the viewfinder snaps, flashes and the result sheet rises.
import { el, esc, icon, slots, hook, captions, offset } from '../kit.js'
import { fit, phone, qr, barcode, art, burst } from '../ui.js'

const css = `
.sc-pg { position: absolute; inset: 0; background: radial-gradient(120% 80% at 50% 35%, #3a2a2c, #141012); }
.sc-top { position: absolute; top: 62px; left: 0; right: 0; text-align: center; font: 650 17px/1 var(--sans); color: rgba(249, 242, 230, .85); letter-spacing: .04em; }
.sc-slip { position: absolute; left: 50%; top: 150px; width: 300px; margin-left: -150px; padding: 20px; border-radius: 14px; background: #fffaf0; color: #2a1016; box-shadow: 0 30px 50px -20px rgba(0, 0, 0, .7); }
.sc-slip h5 { font: 800 15px/1 var(--sans); letter-spacing: .14em; text-transform: uppercase; margin-bottom: 12px; color: #6b4a45; }
.sc-slip .cd { display: block; margin: 0 auto; }
.sc-slip .cd.q { width: 170px; height: 170px; }
.sc-slip .cd.b { width: 240px; height: 90px; }
.sc-slip .cd svg { width: 100%; height: 100%; display: block; }
.sc-slip .tt { margin-top: 14px; font: 700 21px/1.2 var(--sans); text-align: center; }
.sc-slip .art { height: 90px; border-radius: 10px; margin-bottom: 12px; }
.sc-slip .bars { margin-top: 12px; display: grid; gap: 7px; }
.sc-slip .bars i { display: block; height: 8px; border-radius: 4px; background: #efe5d3; }
.sc-vf { position: absolute; width: 0; height: 0; }
.sc-c { position: absolute; width: 46px; height: 46px; border: 6px solid #f4dfa6; }
.sc-c.a { left: 0; top: 0; border-right: 0; border-bottom: 0; border-radius: 14px 0 0 0; }
.sc-c.b { right: 0; top: 0; border-left: 0; border-bottom: 0; border-radius: 0 14px 0 0; }
.sc-c.c { left: 0; bottom: 0; border-right: 0; border-top: 0; border-radius: 0 0 0 14px; }
.sc-c.d { right: 0; bottom: 0; border-left: 0; border-top: 0; border-radius: 0 0 14px 0; }
.sc-line { position: absolute; left: 8px; right: 8px; height: 4px; border-radius: 2px; background: #f4dfa6; box-shadow: 0 0 18px 6px rgba(244, 223, 166, .55); }
.sc-flash { position: absolute; inset: 0; background: #fff; z-index: 20; }
.sc-sheet { position: absolute; left: 0; right: 0; bottom: 0; padding: 24px 22px 34px; border-radius: 28px 28px 0 0; background: var(--paper); z-index: 22; }
.sc-sheet .sh { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.sc-sheet .sh .si { width: 46px; height: 46px; border-radius: 13px; background: var(--burgundy); color: var(--gold-light); display: flex; align-items: center; justify-content: center; flex: none; }
.sc-sheet .sh .si .ic { width: 24px; height: 24px; }
.sc-sheet .sh b { flex: 1; font: 700 20px/1.2 var(--sans); color: var(--band); }
.sc-kv { display: flex; justify-content: space-between; height: 44px; align-items: center; border-bottom: 1.5px solid #f3ebdd; font: 560 17px/1 var(--sans); color: #8a6c5e; }
.sc-kv b { color: var(--band); font-weight: 700; }
`
const HEAD = { order: 'Packing slip', product: 'Product label', shelf: 'Shelf label' }
const SIC = { order: 'package', product: 'tag', shelf: 'warehouse' }

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const { design } = fit(L.visual, 410, 870, { max: 1.3 })
    const { scr } = phone(design)
    tl.fromTo(design, { y: 160, rotation: 4, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    const pg = el('div', 'sc-pg', scr)
    el('div', 'sc-top', pg, `${icon('scan-line')} Point at a QR code or barcode`)
    scr.querySelector('.sbar').style.color = '#f9f2e6'
    const scans = (data.scans || []).slice(0, 3)
    const slips = scans.map((s, i) => {
      const slip = el('div', 'sc-slip', pg)
      el('h5', '', slip, HEAD[s.kind] || 'Label')
      if (s.kind === 'product') art(slip, data.kind || 'electronics', i)
      el('span', 'cd ' + (s.code === 'barcode' ? 'b' : 'q'), slip, s.code === 'barcode' ? barcode(rand, 54) : qr(rand))
      el('div', 'tt', slip, esc(s.title))
      el('div', 'bars', slip, '<i></i><i style="width:70%"></i>')
      slip.dataset.rot = rand.range(-6, 6).toFixed(1)
      return slip
    })
    const vf = el('div', 'sc-vf', pg, '<span class="sc-c a"></span><span class="sc-c b"></span><span class="sc-c c"></span><span class="sc-c d"></span><span class="sc-line"></span>')
    const line = vf.querySelector('.sc-line')
    const flash = el('div', 'sc-flash', scr)
    const sheets = scans.map(s => {
      const sh = el('div', 'sc-sheet', scr)
      el('div', 'sh', sh, `<span class="si">${icon(SIC[s.kind] || 'package')}</span><b>${esc(s.title)}</b>${s.status ? `<span class="pill ok">${esc(s.status)}</span>` : ''}`)
      for (const [k, v] of s.rows || []) el('div', 'sc-kv', sh, `<span>${esc(k)}</span><b>${esc(v)}</b>`)
      return sh
    })
    tl.set(flash, { opacity: 0 }, 0)
    tl.set(sheets, { yPercent: 110 }, 0)
    tl.set(slips, { opacity: 0 }, 0)
    tl.set(vf, { left: 205, top: 330, width: 0, height: 0 }, 0)
    tl.set(vf, { left: 70, top: 160, width: 270, height: 380 }, 2.4)
    tl.fromTo(vf, { opacity: 0, scale: 1.2 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'expo.out' }, 2.4)
    tl.fromTo(line, { top: 8 }, { top: 360, duration: 1.1, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 2.5)

    scans.forEach((s, i) => {
      const { at, dur } = sl[i]
      const slip = slips[i]
      if (i > 0) {
        tl.to(sheets[i - 1], { yPercent: 110, duration: 0.45, ease: 'power3.in' }, at)
        tl.to(slips[i - 1], { x: -300, opacity: 0, duration: 0.5, ease: 'power3.in' }, at)
      }
      tl.fromTo(slip, { x: 300, opacity: 0, rotation: 12 }, { x: 0, opacity: 1, rotation: +slip.dataset.rot, duration: 0.7, ease: 'expo.out' }, at + (i ? 0.2 : 0))
      const cd = offset(slip.querySelector('.cd'), pg)
      const tSnap = at + Math.min(1.1, dur * 0.35)
      tl.to(vf, { left: cd.x - 16, top: cd.y - 16, width: cd.w + 32, height: cd.h + 32, rotation: +slip.dataset.rot, duration: 0.5, ease: 'back.out(1.6)' }, tSnap)
      tl.fromTo(line, { top: 8 }, { top: cd.h + 16, duration: 0.45, ease: 'sine.inOut', yoyo: true, repeat: 1, immediateRender: false }, tSnap - 0.6)
      tl.fromTo(flash, { opacity: 0.85 }, { opacity: 0, duration: 0.4, ease: 'power2.out', immediateRender: false }, tSnap + 0.5)
      ctx.cue(tSnap + 0.5, 'beep')
      tl.to(sheets[i], { yPercent: 0, duration: 0.65, ease: 'expo.out' }, tSnap + 0.7)
      tl.fromTo(sheets[i].querySelectorAll('.sc-kv'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.07, ease: 'power3.out' }, tSnap + 0.9)
      const pill = sheets[i].querySelector('.pill')
      if (pill) tl.fromTo(pill, { scale: 0 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' }, tSnap + 1.1)
      ctx.cue(tSnap + 0.7, 'swipe', 0.6)
    })
    // Closing beat: the last result is marked done.
    if (beats.length > scans.length && scans.length) {
      const { at } = sl[scans.length]
      const last = sheets[scans.length - 1]
      const si = last.querySelector('.si')
      tl.to(si, { backgroundColor: '#3f7a4a', duration: 0.3 }, at + 0.3)
      tl.fromTo(si, { scale: 1 }, { scale: 1.2, duration: 0.2, yoyo: true, repeat: 1 }, at + 0.3)
      const o = offset(si, scr)
      burst(ctx, scr, o.cx, o.cy, at + 0.35, { r: 110 })
      ctx.cue(at + 0.35, 'success')
    }
  },
}
