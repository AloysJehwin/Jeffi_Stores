// The store's Buy now button rolling through all 9 languages, then every language at once.
// The translations come from infra/shared/i18n (resolved in content/i18n.mjs).
import { el, esc, icon, slots, hook, captions } from '../kit.js'
import { fit, art } from '../ui.js'

const css = `
.lg { position: absolute; inset: 0; display: flex; gap: 34px; }
.lg-card { position: relative; flex: none; padding: 22px; border-radius: 32px; background: var(--paper); display: flex; flex-direction: column; gap: 20px; }
.lg-card .art { flex: 1; border-radius: 22px; }
.lg-code { position: absolute; top: 40px; right: 40px; padding: 10px 16px; border-radius: 99px; background: var(--band); color: var(--gold-light); font: 700 22px/1 var(--sans); overflow: hidden; height: 42px; }
.lg-code .stk { display: flex; flex-direction: column; }
.lg-code .stk span { height: 42px; line-height: 22px; white-space: nowrap; }
.lg-btn { position: relative; height: 96px; border-radius: 24px; background: var(--burgundy); color: #fff; overflow: hidden; }
.lg-btn .stk { position: absolute; left: 0; right: 0; top: 0; }
.lg-btn .ln { height: 96px; display: flex; align-items: center; justify-content: center; gap: 16px; font: 700 40px/1 var(--sans); white-space: nowrap; }
.lg-btn .ln .ic { width: 36px; height: 36px; }
.lg-chips { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; align-content: center; }
.lg-chip { position: relative; display: flex; flex-direction: column; justify-content: center; gap: 10px; height: 118px; padding: 0 18px; border-radius: 22px; background: rgba(255, 253, 248, .94); color: var(--band); overflow: hidden; }
.lg-chip b { font: 700 27px/1.1 var(--sans); white-space: nowrap; }
.lg-chip small { font: 600 16px/1 var(--sans); color: #8a6c5e; letter-spacing: .04em; }
.lg-chip .ph { position: absolute; left: 18px; right: 18px; bottom: 16px; padding: 10px 0; border-radius: 12px; background: var(--burgundy); color: #fff; font: 700 21px/1 var(--sans); text-align: center; white-space: nowrap; overflow: hidden; }
.lg-chip .hl { position: absolute; inset: 0; border-radius: 22px; border: 4px solid var(--gold); }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const lines = data.lines || []
    const wide = ctx.fmt === '16x9'
    const W = wide ? 1240 : 840, H = wide ? 660 : 1120
    const { design } = fit(L.visual, W, H, { max: 1.2 })
    const lg = el('div', 'lg', design)
    lg.style.flexDirection = wide ? 'row' : 'column'
    const card = el('div', 'lg-card shadow', lg)
    Object.assign(card.style, wide ? { width: '470px' } : { height: '560px' })
    art(card, data.kind || 'saree', 0)
    const code = el('div', 'lg-code', card)
    const codeStk = el('div', 'stk', code)
    const btn = el('div', 'lg-btn', card)
    const stk = el('div', 'stk', btn)
    const lnEls = lines.map(l => {
      el('span', '', codeStk, esc(l.label))
      return el('div', 'ln', stk, `${icon('shopping-bag')}<span>${esc(l.text)}</span>`)
    })
    const maxW = btn.clientWidth - 40
    lnEls.forEach(n => {
      let fs = 40
      while (n.scrollWidth > maxW && fs > 24) { fs -= 2; n.style.fontSize = fs + 'px' }
    })
    const chips = el('div', 'lg-chips', lg)
    const chipEls = lines.map(l => {
      const c = el('div', 'lg-chip shadow', chips, `<b>${esc(l.label)}</b><small>${esc(l.english)}</small><div class="ph">${esc(l.text)}</div><span class="hl"></span>`)
      const ph = c.querySelector('.ph')
      let fs = 21
      while (ph.scrollWidth > ph.clientWidth && fs > 13) { fs -= 1; ph.style.fontSize = fs + 'px' }
      return c
    })

    tl.fromTo(card, { y: 120, opacity: 0, rotation: -3 }, { y: 0, opacity: 1, rotation: 0, duration: 1.1, ease: 'expo.out' }, 2.15)
    tl.fromTo(chipEls, { opacity: 0, y: 40, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.6, stagger: 0.05, ease: 'back.out(1.6)' }, 2.45)
    tl.set(chipEls.map(c => c.querySelector('.hl')), { opacity: 0 }, 0)
    tl.set(chipEls.map(c => c.querySelector('.ph')), { yPercent: 160 }, 0)
    ctx.cue(2.15, 'whoosh', 0.6)

    // Roll through the languages, then show the phrase on every chip at once.
    const gridAt = ctx.oa - 2.6
    const t0 = start + 0.4
    const step = (gridAt - t0) / Math.max(1, lines.length)
    lines.forEach((_, i) => {
      const t = t0 + i * step
      const hl = chipEls[i].querySelector('.hl')
      if (i > 0) {
        tl.to(stk, { y: -96 * i, duration: 0.55, ease: 'expo.inOut' }, t)
        tl.to(codeStk, { y: -42 * i, duration: 0.55, ease: 'expo.inOut' }, t)
        tl.to(chipEls[i - 1].querySelector('.hl'), { opacity: 0, duration: 0.3 }, t)
        ctx.cue(t, 'tick')
      }
      tl.to(hl, { opacity: 1, duration: 0.3 }, t + 0.1)
      tl.fromTo(chipEls[i], { scale: 1 }, { scale: 1.06, duration: 0.25, yoyo: true, repeat: 1, ease: 'power2.out', immediateRender: false }, t + 0.1)
    })
    tl.to(chipEls[lines.length - 1].querySelector('.hl'), { opacity: 0, duration: 0.3 }, gridAt)
    tl.to(card, { opacity: 0.25, scale: 0.94, duration: 0.6, ease: 'power3.inOut' }, gridAt)
    tl.to(chipEls.map(c => c.querySelector('.ph')), { yPercent: 0, duration: 0.6, stagger: 0.06, ease: 'back.out(1.6)' }, gridAt + 0.2)
    tl.to(chipEls.map(c => c.querySelector('small')), { opacity: 0, duration: 0.3 }, gridAt + 0.2)
    chipEls.forEach(c => { c.style.justifyContent = 'flex-start'; c.style.paddingTop = '22px' })
    ctx.cue(gridAt + 0.2, 'shimmer')
  },
}
