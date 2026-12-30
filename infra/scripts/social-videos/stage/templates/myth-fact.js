// The myth is the hook: it gets struck out and stamped, then the fact card flips in with proof.
import { el, esc, icon, words, slots, hook } from '../kit.js'
import { fit, refit, stamp } from '../ui.js'

const css = `
.mf-q { position: absolute; left: -.42em; top: -.3em; font: 700 2.1em/1 var(--display); color: var(--accent-2); opacity: .5; }
.head.mf-head { position: relative; }
.mf-strike { position: absolute; height: .085em; border-radius: .05em; background: var(--burgundy-bright); transform-origin: 0 50%; }
#stage[data-theme="band"] .mf-strike, #stage[data-theme="burgundy"] .mf-strike { background: var(--gold-light); }
.mf-card { position: absolute; left: 0; right: 0; top: 0; padding: 46px 48px 40px; border-radius: 32px; background: var(--paper); color: var(--band); }
.mf-tag { display: inline-flex; align-items: center; gap: 10px; padding: 10px 18px; border-radius: 99px; background: #e3efdf; color: var(--ok); font: 800 20px/1 var(--sans); letter-spacing: .16em; }
.mf-tag .ic { width: 22px; height: 22px; }
.mf-fact { margin-top: 22px; font: 650 50px/1.1 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.015em; }
.mf-fact .w { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: .1em; margin-bottom: -.1em; }
.mf-fact .wi { display: inline-block; }
.mf-slot { overflow: hidden; }
.mf-slot .mf-row { margin-top: 16px; }
.mf-slot:first-child .mf-row { margin-top: 30px; }
.mf-row { display: flex; align-items: center; gap: 18px; padding: 16px 18px; border-radius: 20px; background: #f7f0e3; font: 560 26px/1.3 var(--sans); }
.mf-row .ri { width: 54px; height: 54px; border-radius: 16px; background: var(--burgundy); color: var(--gold-light); display: flex; align-items: center; justify-content: center; flex: none; }
.mf-row .ri .ic { width: 28px; height: 28px; }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats } = ctx
    L.head.classList.add('mf-head')
    const start = hook(ctx, L)
    el('span', 'mf-q', L.head, '\u201c')
    // Strike each line of the myth.
    const lines = new Map()
    for (const w of L.head.querySelectorAll('.w')) {
      const key = Math.round(w.offsetTop / 4)
      const l = lines.get(key) || { top: w.offsetTop, h: w.offsetHeight, left: Infinity, right: 0 }
      l.left = Math.min(l.left, w.offsetLeft)
      l.right = Math.max(l.right, w.offsetLeft + w.offsetWidth)
      lines.set(key, l)
    }
    const bars = [...lines.values()].map(l => {
      const b = el('span', 'mf-strike', L.head)
      Object.assign(b.style, { left: l.left - 6 + 'px', width: l.right - l.left + 12 + 'px', top: l.top + l.h * 0.52 + 'px' })
      return b
    })
    const tS = start + 0.35
    tl.fromTo(bars, { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: 'power3.inOut', stagger: 0.18 }, tS)
    ctx.cue(tS, 'scratch')
    tl.to(L.head, { opacity: 0.55, duration: 0.5 }, tS + 0.5)
    // Over the end of the myth's lines, so it never reaches into the visual beside it (16:9).
    const right = L.head.offsetLeft + Math.max(...[...lines.values()].map(l => l.right))
    stamp(ctx, L.grp, 'Myth', tS + 0.55, { x: Math.max(0, Math.min(L.grp.offsetWidth - 170, right - 150)), y: -46, rot: -9 })

    const f = fit(L.visual, 860, 600, { max: 1.2 })
    const cardEl = el('div', 'mf-card shadow', f.design)
    const tag = el('div', 'mf-tag', cardEl, `${icon('circle-check')}<span>FACT</span>`)
    const fact = el('div', 'mf-fact', cardEl)
    const fw = words(fact, beats[0].text, { mark: false })
    const rowsEl = el('div', 'mf-rows', cardEl)
    const rows = beats.slice(1).map(b => el('div', 'mf-row', el('div', 'mf-slot', rowsEl), `<span class="ri">${icon(b.icon || 'check')}</span><span>${esc(b.text)}</span>`))
    refit(f, cardEl.offsetHeight, { max: 1.2 })
    // The card grows with each row instead of holding empty space for rows still to come, staying centred.
    const slotsEl = rows.map(r => r.parentNode), hs = slotsEl.map(x => x.offsetHeight)
    const rest = k => hs.slice(k).reduce((a, b) => a + b, 0) / 2

    const sl = slots(start + 1.25, ctx.oa - 0.1, beats.length)
    const a0 = sl[0].at
    tl.fromTo(cardEl, { scaleX: 0, rotation: -4, opacity: 0 }, { scaleX: 1, rotation: 0, opacity: 1, duration: 0.7, ease: 'back.out(1.4)' }, a0)
    ctx.cue(a0, 'flip')
    tl.fromTo(tag, { scale: 1.8, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.4)' }, a0 + 0.45)
    ctx.cue(a0 + 0.55, 'stamp', 0.7)
    tl.fromTo(fw, { yPercent: 110 }, { yPercent: 0, duration: 0.7, ease: 'expo.out', stagger: 0.05 }, a0 + 0.6)
    tl.set(rows, { opacity: 0 }, 0)
    tl.set(slotsEl, { height: 0 }, 0)
    tl.set(cardEl, { y: rest(0) }, 0)
    rows.forEach((r, i) => {
      const at = sl[i + 1].at
      tl.to(slotsEl[i], { height: hs[i], duration: 0.6, ease: 'expo.out' }, at)
      tl.to(cardEl, { y: rest(i + 1), duration: 0.6, ease: 'expo.out' }, at)
      tl.fromTo(r, { opacity: 0, x: -50 }, { opacity: 1, x: 0, duration: 0.7, ease: 'expo.out' }, at)
      tl.fromTo(r.querySelector('.ri'), { scale: 0, rotation: -30 }, { scale: 1, rotation: 0, duration: 0.55, ease: 'back.out(2.2)' }, at + 0.1)
      ctx.cue(at, 'pop')
    })
  },
}
