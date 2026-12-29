// Big numbers counting up, each pushing the last one out. Every value comes from a fact.
import { el, words, num, slots, hook, countUp } from '../kit.js'

const css = `
.sx { position: absolute; inset: 0; display: grid; align-items: center; }
.sx-b { grid-area: 1 / 1; display: flex; flex-direction: column; align-items: center; text-align: center; }
#stage[data-f="16x9"] .sx-b { align-items: flex-start; text-align: left; }
.sx-n { position: relative; font: 700 calc(var(--u) * 24)/.95 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.035em; color: var(--accent); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sx-n > span { display: inline-block; }
.sx-n small { font-size: .46em; letter-spacing: -.01em; margin-left: .08em; }
.sx-z { height: 4px; width: calc(var(--u) * 40); margin: calc(var(--u) * 2.6) 0; transform-origin: 0 50%; background: linear-gradient(90deg, transparent, #c9a24e 18%, #f4dfa6 50%, #c9a24e 82%, transparent); }
.sx-l { font: 560 calc(var(--u) * 4.4)/1.22 var(--sans); color: var(--ink); max-width: 92%; text-wrap: balance; }
.sx-l .w { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: .1em; margin-bottom: -.1em; }
.sx-l .wi { display: inline-block; }
`

export default {
  css,
  build(ctx, L) {
    const { tl, beats, u } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.1, beats.length)
    const box = el('div', 'sx', L.visual)
    beats.forEach((b, i) => {
      const { at } = sl[i]
      const blk = el('div', 'sx-b', box)
      const n = el('div', 'sx-n', blk)
      const dec = Number.isInteger(b.value) ? 0 : 1
      const fmt = v => `${b.prefix || ''}${num(v, dec)}`
      const val = el('span', '', n)
      if (b.suffix) el('small', '', n, b.suffix.replace(/[&<>]/g, ''))
      val.textContent = fmt(b.value)
      let fs = 24 * u
      while (n.scrollWidth > box.clientWidth && fs > 10 * u) { fs -= u; n.style.fontSize = fs + 'px' }
      const z = el('div', 'sx-z', blk)
      const l = el('div', 'sx-l', blk)
      const lw = words(l, b.label, { mark: false })
      tl.set(blk, { opacity: 0 }, 0)
      tl.set(blk, { opacity: 1 }, at)
      tl.fromTo(n, { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.7, ease: 'expo.out' }, at)
      // Small values (1-2 days, 9 languages) land in one move; counting them up only flickers.
      if (b.value >= 20) {
        countUp(ctx, val, { to: b.value, at: at + 0.05, dur: Math.min(1.6, sl[i].dur * 0.55), fmt })
        ctx.cue(at, 'count', Math.min(1.6, sl[i].dur * 0.55))
      } else {
        tl.fromTo(val, { scale: 1.6 }, { scale: 1, duration: 0.6, ease: 'back.out(2)' }, at + 0.05)
        ctx.cue(at + 0.1, 'slam', 0.6)
      }
      tl.fromTo(z, { scaleX: 0 }, { scaleX: 1, duration: 0.7, ease: 'power3.inOut' }, at + 0.35)
      tl.fromTo(lw, { yPercent: 110 }, { yPercent: 0, duration: 0.6, ease: 'expo.out', stagger: 0.04 }, at + 0.45)
      if (i < beats.length - 1) tl.to(blk, { yPercent: -30, opacity: 0, duration: 0.45, ease: 'power3.in' }, sl[i + 1].at - 0.2)
    })
  },
}
