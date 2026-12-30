// A phone chat: messages and cards arrive one by one (a generic chat, not any app's look).
import { el, esc, icon, slots, hook, captions } from '../kit.js'
import { fit, phone, art } from '../ui.js'

const css = `
.ch-pg { position: absolute; inset: 0; padding-top: 52px; background: #f4ecdf; }
.ch-head { position: relative; z-index: 3; display: flex; align-items: center; gap: 12px; height: 76px; padding: 0 16px; background: var(--paper); border-bottom: 1.5px solid #eadcc4; }
.ch-head .bk { width: 22px; height: 22px; color: #6b4a45; transform: rotate(180deg); }
.ch-av { width: 46px; height: 46px; border-radius: 50%; background: var(--burgundy); color: var(--gold-light); font: 700 18px/46px var(--sans); text-align: center; flex: none; }
.ch-who { flex: 1; min-width: 0; }
.ch-who b { display: block; font: 700 18px/1.15 var(--sans); color: var(--band); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ch-st { position: relative; height: 18px; font: 560 14px/18px var(--sans); color: var(--sage-deep); }
.ch-st span { position: absolute; left: 0; top: 0; white-space: nowrap; }
.ch-label { padding: 7px 11px; border-radius: 99px; background: var(--gold-soft); color: var(--gold-deep); font: 750 13px/1 var(--sans); white-space: nowrap; }
.ch-view { position: absolute; top: 128px; bottom: 82px; left: 0; right: 0; overflow: hidden; background-image: radial-gradient(rgba(123, 30, 58, .07) 1.4px, transparent 1.6px); background-size: 22px 22px; }
.ch-msgs { position: absolute; left: 0; right: 0; top: 0; padding: 18px 14px; display: flex; flex-direction: column; gap: 10px; }
.ch-b { position: relative; max-width: 80%; padding: 12px 15px 22px; font: 520 17px/1.35 var(--sans); }
.ch-b.them { align-self: flex-start; background: #fff; color: var(--band); border-radius: 20px 20px 20px 6px; transform-origin: 0 100%; }
.ch-b.me { align-self: flex-end; background: var(--burgundy); color: var(--frame); border-radius: 20px 20px 6px 20px; transform-origin: 100% 100%; }
.ch-b .tk { position: absolute; right: 10px; bottom: 6px; width: 16px; height: 16px; color: rgba(249, 242, 230, .55); }
.ch-b.card { padding: 0; width: 286px; background: #fff; color: var(--band); overflow: hidden; }
.ch-b.card .tk { color: #b9a596; }
.ch-c-art { height: 140px; }
.ch-c-file { display: flex; align-items: center; gap: 12px; padding: 14px; }
.ch-c-file .fi { width: 52px; height: 52px; border-radius: 12px; background: var(--rose); color: var(--burgundy); display: flex; align-items: center; justify-content: center; flex: none; }
.ch-c-file .fi .ic { width: 26px; height: 26px; }
.ch-c-body { padding: 12px 14px 4px; }
.ch-c-kind { font: 750 11px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: var(--gold-deep); margin-bottom: 6px; }
.ch-c-t { font: 700 17px/1.25 var(--sans); }
.ch-c-s { margin-top: 4px; font: 500 15px/1.35 var(--sans); color: #6b4a45; }
.ch-c-btn { display: flex; align-items: center; justify-content: center; gap: 8px; height: 48px; margin-top: 10px; border-top: 1.5px solid #f0e6d4; font: 700 16px/1 var(--sans); color: var(--burgundy); }
.ch-c-btn .ic { width: 18px; height: 18px; }
.ch-comp { position: absolute; left: 0; right: 0; bottom: 0; height: 82px; padding: 12px 14px 26px; display: flex; gap: 10px; align-items: center; background: var(--paper); border-top: 1.5px solid #eadcc4; }
.ch-in { flex: 1; height: 44px; border-radius: 22px; background: #f3ebdd; padding: 0 16px; font: 500 16px/44px var(--sans); color: #a08876; }
.ch-send { width: 44px; height: 44px; border-radius: 50%; background: var(--burgundy); color: var(--gold-light); display: flex; align-items: center; justify-content: center; }
.ch-send .ic { width: 20px; height: 20px; }
`

const CARD = { product: ['shopping-bag', 'Product'], template: ['message-circle', 'Template'], invoice: ['file-text', 'Invoice'], payment: ['indian-rupee', 'Payment link'] }

function card(parent, c, kind) {
  const b = el('div', 'ch-b me card', parent)
  if (c.kind === 'product') art(b, kind, 0, 'ch-c-art')
  if (c.kind === 'invoice' || c.kind === 'payment') {
    el('div', 'ch-c-file', b, `<div class="fi">${icon(CARD[c.kind][0])}</div><div><div class="ch-c-t">${esc(c.title)}</div><div class="ch-c-s">${esc(c.sub || '')}</div></div>`)
  } else {
    el('div', 'ch-c-body', b, `<div class="ch-c-kind">${CARD[c.kind]?.[1] || ''}</div><div class="ch-c-t">${esc(c.title)}</div><div class="ch-c-s">${esc(c.sub || '')}</div>`)
  }
  if (c.button) el('div', 'ch-c-btn', b, `${icon(c.kind === 'template' ? 'link' : 'chevron-right')}<span>${esc(c.button)}</span>`)
  return b
}

export default {
  css,
  build(ctx, L) {
    const { tl, beats, data } = ctx
    const start = hook(ctx, L)
    const sl = slots(start, ctx.oa - 0.15, beats.length)
    captions(ctx, L, beats.map(b => b.text), sl)
    const { design } = fit(L.visual, 410, 870, { max: 1.3 })
    const { scr } = phone(design)
    tl.fromTo(design, { y: 160, rotation: -5, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 1.1, ease: 'expo.out' }, 2.15)
    ctx.cue(2.15, 'whoosh', 0.6)

    const pg = el('div', 'ch-pg', scr)
    const head = el('div', 'ch-head', pg, icon('chevron-right', 'bk'))
    const initials = String(data.title || 'Chat').split(/\s+/).filter(w => /\w/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase()
    el('div', 'ch-av', head, esc(initials))
    const who = el('div', 'ch-who', head, `<b>${esc(data.title || 'Customer')}</b>`)
    const st = el('div', 'ch-st', who)
    const online = el('span', '', st, 'online')
    const typing = el('span', '', st, 'typing...')
    const label = data.label ? el('span', 'ch-label', head, esc(data.label)) : null
    const view = el('div', 'ch-view', pg)
    const msgs = el('div', 'ch-msgs', view)
    el('div', 'ch-comp', pg, `<div class="ch-in">Message</div><div class="ch-send">${icon('send')}</div>`)

    const list = (data.messages || []).map(m => {
      const b = m.card ? card(msgs, m.card, data.kind || 'fashion') : el('div', `ch-b ${m.from}`, msgs, esc(m.text))
      const tk = m.from === 'me' ? el('span', 'tk', b, icon('check-check')) : null
      return { m, b, tk }
    })
    const VH = view.clientHeight
    tl.set(typing, { opacity: 0 }, 0)
    tl.set(list.map(x => x.b), { opacity: 0 }, 0)
    if (label) tl.fromTo(label, { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.5)' }, (sl[1] || sl[0]).at + 0.3)

    // The first message lands as the phone settles, so the chat is never empty on screen.
    const t0 = 2.85, t1 = ctx.oa - 0.7
    const gap = (t1 - t0) / Math.max(1, list.length)
    list.forEach(({ m, b, tk }, k) => {
      const t = t0 + k * gap + (k && m.from === 'them' ? 0.55 : 0)
      if (m.from === 'them') {
        const ty = Math.max(2.4, t - 0.6)
        tl.to(online, { opacity: 0, duration: 0.15 }, ty)
        tl.to(typing, { opacity: 1, duration: 0.15 }, ty)
        tl.to(typing, { opacity: 0, duration: 0.15 }, t)
        tl.to(online, { opacity: 1, duration: 0.15 }, t)
      }
      const bottom = b.offsetTop + b.offsetHeight + 18
      const scroll = Math.max(0, bottom - VH)
      tl.to(msgs, { y: -scroll, duration: 0.55, ease: 'expo.out' }, t)
      tl.fromTo(b, { opacity: 0, scale: 0.6, y: 24 }, { opacity: 1, scale: 1, y: 0, duration: 0.55, ease: 'back.out(1.6)' }, t)
      ctx.cue(t, m.from === 'me' ? 'send' : 'receive')
      if (tk) tl.to(tk, { color: '#c9a24e', duration: 0.3 }, t + 0.6)
    })
  },
}
