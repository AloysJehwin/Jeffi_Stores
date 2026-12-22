// Pure kinetic type: colour panels wipe up and each beat lands with its own move.
import { el, words, slots, hook, fitText } from '../kit.js'

const css = `
.kn-panels { position: absolute; inset: 0; z-index: 1; }
.kn-panel { position: absolute; inset: 0; }
.kn-beat { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: calc(var(--u) * 2.5); }
#stage[data-f="16x9"] .kn-beat { padding: 0 6%; }
.kn-big { position: relative; isolation: isolate; font: 680 calc(var(--u) * 24)/.92 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.03em; white-space: nowrap; }
.kn-big .mk { position: absolute; left: -4%; right: -4%; bottom: 10%; height: 26%; z-index: -1; border-radius: .06em; transform-origin: 0 50%; }
.kn-text { font: 640 calc(var(--u) * 8.4)/1.04 var(--display); font-variation-settings: "SOFT" 100; letter-spacing: -.02em; max-width: 100%; text-wrap: balance; }
.kn-text .w { display: inline-block; overflow: hidden; vertical-align: top; padding: .06em .02em .12em; margin: -.06em -.02em -.12em; }
.kn-text .wi { display: inline-block; }
`
const LIGHT = [['#7b1e3a', '#f9f2e6', '#c9a24e'], ['#2a1016', '#f3e4cc', '#9b2d4f'], ['#f2e4c4', '#2a1016', '#f4dfa6'], ['#f5e1df', '#2a1016', '#e9c4c6']]
const DARK = [['#f9f2e6', '#2a1016', '#f2e4c4'], ['#7b1e3a', '#f9f2e6', '#9b2d4f'], ['#c9a24e', '#2a1016', '#f4dfa6'], ['#2a1016', '#f3e4cc', '#5e1429']]

export default {
  css,
  layout: 'full',
  build(ctx, L) {
    const { tl, beats, u } = ctx
    const start = hook(ctx, L, { mode: 'out' }) - 0.3
    const sl = slots(start, ctx.oa - 0.05, beats.length)
    const dark = ['burgundy', 'band'].includes(ctx.video.theme)
    const pal = dark ? DARK : LIGHT
    const panels = el('div', 'kn-panels', ctx.root)
    ctx.root.insertBefore(panels, L.scene)
    beats.forEach((b, i) => {
      const [bg, ink, mark] = pal[i % pal.length]
      const { at } = sl[i]
      const p = el('div', 'kn-panel', panels)
      p.style.background = bg
      const dir = i % 2 ? 'inset(0% 0% 100% 0%)' : 'inset(100% 0% 0% 0%)'
      tl.fromTo(p, { clipPath: dir }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.6, ease: 'expo.inOut' }, at - 0.1)
      ctx.cue(at - 0.1, 'whoosh', 0.7)

      const beat = el('div', 'kn-beat', L.visual)
      beat.style.color = ink
      let big = null
      if (b.big) {
        big = el('div', 'kn-big', beat, `<span class="bt"></span><span class="mk"></span>`)
        big.querySelector('.bt').textContent = b.big
        big.querySelector('.mk').style.background = mark
        fitText(big, { max: 24 * u, min: 10 * u })
      }
      const text = el('div', 'kn-text', beat)
      const ws = words(text, b.text, { mark: false })
      text.querySelectorAll('.wi.acc').forEach(a => { a.style.color = ['#f9f2e6', '#f2e4c4', '#f5e1df', '#c9a24e'].includes(bg) ? '#7b1e3a' : '#f4dfa6' })
      fitText(text, { max: (b.big ? 7 : 8.4) * u, min: 4.5 * u, height: 8.4 * u * 1.04 * (b.big ? 3 : 4) })
      const t = at + 0.25
      if (big) {
        tl.fromTo(big, { scale: 1.5, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'back.out(1.6)' }, t)
        tl.fromTo(big.querySelector('.mk'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: 'power3.inOut' }, t + 0.35)
        ctx.cue(t + 0.1, 'slam')
      }
      const tw = t + (big ? 0.35 : 0)
      const style = i % 3
      if (style === 0) tl.fromTo(ws, { yPercent: 115 }, { yPercent: 0, duration: 0.7, ease: 'expo.out', stagger: 0.06 }, tw)
      if (style === 1) tl.fromTo(ws, { scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(1.8)', stagger: 0.07 }, tw)
      if (style === 2) tl.fromTo(ws, { xPercent: -60, opacity: 0, rotation: -8 }, { xPercent: 0, opacity: 1, rotation: 0, duration: 0.6, ease: 'expo.out', stagger: 0.06 }, tw)
      if (style === 1 && !big) ctx.cue(tw, 'slam', 0.7)
      tl.set(beat, { opacity: 0 }, 0)
      tl.set(beat, { opacity: 1 }, at)
      if (i < beats.length - 1) tl.to(beat, { y: -60, opacity: 0, duration: 0.35, ease: 'power3.in' }, sl[i + 1].at - 0.25)
    })
  },
}
