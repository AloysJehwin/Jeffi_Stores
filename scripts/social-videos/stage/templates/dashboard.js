// The admin dashboard: tiles count up, the chart draws, then the camera spotlights each beat's panel.
import { el, esc, icon, num, slots, hook, captions, countUp, drawPath, offset } from '../kit.js'
import { fit, browser } from '../ui.js'

const css = `
.db { position: absolute; inset: 0; display: flex; background: #faf5ec; }
.db-side { width: 220px; flex: none; padding: 26px 18px; background: var(--paper); border-right: 1.5px solid #efe5d3; }
.db-side b { display: block; font: 650 24px/1.1 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); margin-bottom: 26px; }
.db-nav { display: flex; align-items: center; gap: 12px; height: 46px; padding: 0 12px; border-radius: 12px; font: 600 16px/1 var(--sans); color: #6b4a45; }
.db-nav .ic { width: 20px; height: 20px; }
.db-nav.on { background: var(--rose); color: var(--burgundy); }
.db-main { position: relative; flex: 1; overflow: hidden; }
.db-cam { position: absolute; left: 0; top: 0; right: 0; padding: 26px 28px; transform-origin: 0 0; }
.db-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
.db-top h3 { font: 650 32px/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.db-grid { display: grid; gap: 18px; }
.db-kpis { display: grid; gap: 16px; }
.db-kpi { padding: 20px 22px; border-radius: 20px; background: var(--paper); }
.db-kpi small { display: block; font: 650 15px/1 var(--sans); color: #8a6c5e; letter-spacing: .02em; }
.db-kpi b { display: block; margin-top: 12px; font: 680 38px/1 var(--display); font-variation-settings: "SOFT" 100; color: var(--band); }
.db-card { position: relative; padding: 20px 22px; border-radius: 22px; background: var(--paper); }
.db-card h4 { display: flex; justify-content: space-between; align-items: center; font: 700 19px/1 var(--sans); color: var(--band); margin-bottom: 14px; }
.db-chart svg { display: block; width: 100%; overflow: visible; }
.db-tip { position: absolute; padding: 9px 12px; border-radius: 10px; background: var(--band); color: var(--frame); font: 700 16px/1 var(--sans); white-space: nowrap; }
.db-al { display: flex; align-items: center; gap: 12px; height: 58px; border-bottom: 1.5px solid #f3ebdd; font: 580 17px/1.2 var(--sans); color: var(--band); }
.db-al .dt { width: 12px; height: 12px; border-radius: 50%; flex: none; }
.db-al .ic { margin-left: auto; width: 18px; height: 18px; color: #b9a596; }
.db-or { display: grid; grid-template-columns: 110px 1fr 120px; align-items: center; height: 54px; border-bottom: 1.5px solid #f3ebdd; font: 580 17px/1 var(--sans); color: var(--band); }
.db-or span:nth-child(2) { color: #8a6c5e; }
.db-ring { position: absolute; inset: -6px; border-radius: 26px; border: 4px solid var(--gold); pointer-events: none; }
`

const NAV = [['layout-dashboard', 'Dashboard'], ['shopping-bag', 'Orders'], ['package', 'Products'], ['users', 'Customers'], ['chart-column', 'Reports'], ['store', 'Store']]
const TONE = { warn: '#b4542b', info: '#2f5f8a', ok: '#3f7a4a' }

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data, rand } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const wide = ctx.fmt === '16x9'
    const W = wide ? 1280 : 820, H = wide ? 820 : 1180
    const { design } = fit(L.visual, W, H, { max: 1.2 })
    const { body } = browser(design, 'yourstore.jeffistores.in/admin')
    tl.fromTo(design, { y: 140, opacity: 0, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    ctx.cue(2.15, 'whoosh', 0.6)

    const db = el('div', 'db', body)
    if (wide) {
      const side = el('div', 'db-side', db, '<b>Your store</b>')
      NAV.forEach(([ic, t], i) => el('div', 'db-nav' + (i ? '' : ' on'), side, `${icon(ic)}<span>${t}</span>`))
    }
    const main = el('div', 'db-main', db)
    const cam = el('div', 'db-cam', main)
    el('div', 'db-top', cam, `<h3>Dashboard</h3><span class="pill gold">${icon('calendar')} Last 30 days</span>`)
    const grid = el('div', 'db-grid', cam)
    grid.style.gridTemplateColumns = wide ? '1.6fr 1fr' : '1fr'

    const kpis = el('div', 'db-kpis', grid)
    kpis.style.gridColumn = '1 / -1'
    const kl = (data.kpis || []).slice(0, 4)
    kpis.style.gridTemplateColumns = `repeat(${wide ? kl.length : 2}, 1fr)`
    const kpiEls = kl.map(k => {
      const t = el('div', 'db-kpi shadow', kpis, `<small>${esc(k.label)}</small><b></b>`)
      return { t, b: t.querySelector('b'), k }
    })

    const chart = el('div', 'db-card db-chart shadow', grid, `<h4><span>Revenue</span><span class="pill info">${icon('trending-up')} Orders</span></h4>`)
    const CW = wide ? 640 : 730, CH = wide ? 250 : 260
    const pts = Array.from({ length: 12 }, (_, i) => ({ x: (i / 11) * CW, y: CH - (0.18 + 0.6 * (i / 11) + rand.range(-0.1, 0.12)) * CH }))
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')
    const grids = [0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${CW}" y1="${CH * f}" y2="${CH * f}" stroke="#f0e6d4" stroke-width="2"/>`).join('')
    const bars = pts.map(p => `<rect class="bar" x="${(p.x - 9).toFixed(1)}" y="${CH - (CH - p.y) * 0.45}" width="18" height="${(CH - p.y) * 0.45}" rx="5" fill="#f2e4c4"/>`).join('')
    el('div', '', chart, `<svg viewBox="0 -10 ${CW} ${CH + 20}" height="${CH + 20}"><defs><linearGradient id="dbg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7b1e3a" stop-opacity=".22"/><stop offset="1" stop-color="#7b1e3a" stop-opacity="0"/></linearGradient></defs>${grids}${bars}<path class="area" d="${line}L${CW} ${CH}L0 ${CH}Z" fill="url(#dbg)"/><path class="ln" d="${line}" fill="none" stroke="#7b1e3a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>${pts.map(p => `<circle class="pt" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7" fill="#fffdf8" stroke="#7b1e3a" stroke-width="3.5"/>`).join('')}</svg>`)
    const peak = pts[pts.length - 1]
    const tip = el('div', 'db-tip', chart, 'Today')

    const alerts = el('div', 'db-card shadow', grid, `<h4><span>Needs attention</span>${icon('triangle-alert')}</h4>`)
    const alertEls = (data.alerts || []).slice(0, 4).map(a => el('div', 'db-al', alerts, `<span class="dt" style="background:${TONE[a.tone] || TONE.info}"></span><span>${esc(a.text)}</span>${icon('chevron-right')}`))

    const orders = el('div', 'db-card shadow', grid, `<h4><span>Recent orders</span><span class="pill brand">View all</span></h4>`)
    orders.style.gridColumn = '1 / -1'
    const ST = [['To pack', 'warn'], ['Shipped', 'info'], ['Delivered', 'ok'], ['Packed', 'ok']]
    const orderEls = ST.map(([st, tone], i) => el('div', 'db-or', orders, `<span>#${2091 - i}</span><span>${1 + ((i * 3) % 4)} items · ${i % 2 ? 'COD' : 'UPI'}</span><span class="pill ${tone}">${st}</span>`))

    // Entrance
    const panels = { kpis, chart, alerts, orders }
    tl.fromTo([kpis, chart, alerts, orders], { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.8, stagger: 0.12, ease: 'expo.out' }, 2.4)
    kpiEls.forEach((k, i) => countUp(ctx, k.b, { to: k.k.value, at: 2.6 + i * 0.1, dur: 1.6, fmt: v => (k.k.prefix || '') + num(Math.round(v)) }))
    const ln = chart.querySelector('.ln')
    drawPath(ctx, ln, 2.8, 1.4, 'power2.inOut')
    tl.fromTo(chart.querySelector('.area'), { opacity: 0 }, { opacity: 1, duration: 0.8 }, 3.4)
    tl.fromTo(chart.querySelectorAll('.bar'), { scaleY: 0, transformOrigin: '50% 100%' }, { scaleY: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out' }, 2.8)
    tl.fromTo(chart.querySelectorAll('.pt'), { scale: 0, transformOrigin: '50% 50%' }, { scale: 1, duration: 0.4, stagger: 0.1, ease: 'back.out(3)' }, 2.9)
    tl.fromTo([...alertEls, ...orderEls], { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.6, stagger: 0.06, ease: 'expo.out' }, 2.9)
    tl.set(tip, { opacity: 0 }, 0)
    ctx.cue(2.6, 'tick'); ctx.cue(2.9, 'tick')

    // Camera: zoom onto each beat's panel, spotlight it, then pull back out before the outro.
    const vw = main.clientWidth, vh = main.clientHeight
    const cw = cam.offsetWidth, ch = cam.offsetHeight
    const ring = el('div', 'db-ring', cam)
    tl.set(ring, { opacity: 0 }, 0)
    const all = Object.values(panels)
    beats.forEach((b, i) => {
      const p = panels[b.focus] || all[i % all.length]
      const o = offset(p, cam)
      const z = Math.max(1, Math.min(1.45, (vw * 0.94) / o.w, (vh * 0.9) / o.h))
      const x = Math.max(vw - cw * z, Math.min(0, vw / 2 - o.cx * z))
      const y = Math.max(Math.min(0, vh - ch * z), Math.min(0, vh / 2 - o.cy * z))
      const at = sl[i].at + 0.1
      tl.to(cam, { x, y, scale: z, duration: 1, ease: 'expo.inOut' }, at)
      tl.to(all.filter(q => q !== p), { opacity: 0.35, duration: 0.5 }, at + 0.2)
      tl.to(p, { opacity: 1, duration: 0.5 }, at + 0.2)
      tl.set(ring, { left: o.x - 6, top: o.y - 6, width: o.w + 12, height: o.h + 12, right: 'auto', bottom: 'auto' }, at + 0.5)
      tl.fromTo(ring, { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'power3.out', immediateRender: false }, at + 0.55)
      tl.to(ring, { opacity: 0, duration: 0.3 }, sl[i].end - 0.1)
      ctx.cue(at, 'zoom')
      if (p === chart) {
        tl.set(tip, { left: Math.min((peak.x / CW) * (chart.clientWidth - 44) + 22 - 30, chart.clientWidth - tip.offsetWidth - 14), top: 60 + peak.y - 40 }, at)
        tl.fromTo(tip, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4, ease: 'back.out(2)', immediateRender: false }, at + 0.8)
      }
      if (p === alerts) tl.fromTo(alertEls, { backgroundColor: 'rgba(201,162,78,0)' }, { backgroundColor: 'rgba(201,162,78,.16)', duration: 0.3, stagger: 0.25, yoyo: true, repeat: 1, immediateRender: false }, at + 0.7)
    })
    const back = ctx.oa - 0.6
    tl.to(cam, { x: 0, y: 0, scale: 1, duration: 0.9, ease: 'expo.inOut' }, back)
    tl.to(all, { opacity: 1, duration: 0.4 }, back)
  },
}
