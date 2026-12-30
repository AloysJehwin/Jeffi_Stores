// The phone audit (infra/docs/MOBILE_UI.md): what one page looks like at phone width, measured in the page. shots --audit
// keeps it per page; infra/scripts/mobile-audit.mjs reads it and says what breaks the guide.

/** Runs inside the page, so it uses nothing from outside. Facts only: the rules are the reader's. */
export function phoneFacts() {
  const vw = document.documentElement.clientWidth
  const round = Math.round
  const styleOf = new Map()
  const css = el => { let s = styleOf.get(el); if (!s) styleOf.set(el, (s = getComputedStyle(el))); return s }
  const seen = el => {
    if (el.closest('[aria-hidden="true"], script, style, template, noscript, nextjs-portal')) return false
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const r = el.getBoundingClientRect()
    // A closed drawer waits beside the screen.
    return r.width > 1 && r.height > 1 && r.right > 0 && r.left < vw
  }
  const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[,/ ]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1 }
  // Something that draws its own edge: a fill, a border on two sides or more, or a shadow.
  const boxed = el => {
    const s = css(el)
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(s[`border${k}Width`]) > 0 && alpha(s[`border${k}Color`]) > 0).length
    return alpha(s.backgroundColor) > 0.02 || s.backgroundImage !== 'none' || sides >= 2 || (s.boxShadow !== 'none' && /rgba?\([^)]*[1-9]/.test(s.boxShadow))
  }
  // A store's own design (a code site's cs- blocks, a section preview) keeps the store's look: it is not audited.
  const design = el => { for (let n = el; n && n !== document.body; n = n.parentElement) if (n.hasAttribute('data-site-design') || [...n.classList].some(c => /^cs-[0-9a-f]{8}$/.test(c))) return true; return false }
  // A flat area (no corner, border or shadow) is a band of the page, not a card: what stands inside it counts.
  const flat = el => { const s = css(el); return parseFloat(s.borderTopLeftRadius) < 1 && ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(s[`border${k}Width`]) > 0 && alpha(s[`border${k}Color`]) > 0).length < 2 && !(s.boxShadow !== 'none' && /rgba?\([^)]*[1-9]/.test(s.boxShadow)) }
  const words = el => (el.innerText || '').trim().replace(/\s+/g, ' ')
  const label = el => (words(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().slice(0, 40)
  const cls = el => (typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 14).join(' ') : '')
  // Where it stands: the nearest parents that say something.
  const place = el => {
    const up = []
    for (let n = el.parentElement; n && n !== document.body && up.length < 3; n = n.parentElement) {
      const c = cls(n).split(' ').filter(x => !/^(flex|grid|block|relative|min-w-0|w-full)$/.test(x)).slice(0, 3).join('.')
      if (n.id || c) up.unshift(`${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${c ? `.${c}` : ''}`)
    }
    return up.join(' > ').slice(0, 160)
  }
  const layer = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const p = css(n).position
      if (n.getAttribute('role') === 'dialog') return 'dialog'
      if (p === 'fixed' || p === 'sticky') { const r = n.getBoundingClientRect(); if (r.width >= vw - 1 && r.height >= innerHeight - 1) continue; return r.top > innerHeight * 0.5 ? 'bottom' : r.height > innerHeight * 0.6 ? 'drawer' : 'top' }
    }
    return 'page'
  }
  // The area a finger can hit: a ::before or ::after of the control that reaches past it counts (.hit-44).
  const tap = el => {
    const r = el.getBoundingClientRect()
    let w = r.width, h = r.height
    if (css(el).position !== 'static') {
      for (const pseudo of ['::before', '::after']) {
        const s = getComputedStyle(el, pseudo)
        if (s.content === 'none' || s.content === 'normal' || s.position !== 'absolute') continue
        w = Math.max(w, parseFloat(s.width) || 0); h = Math.max(h, parseFloat(s.height) || 0)
      }
    }
    return [round(w), round(h)]
  }

  const TEXTY = /^(text|search|email|url|tel|number|password|date|datetime-local|time|month|week|)$/
  // How tall an element's own words stand. A grown tap area (.hit-44::before) counts into scrollHeight, so it is away meanwhile.
  const noTapArea = new CSSStyleSheet()
  noTapArea.replaceSync('[data-audit-words]::before, [data-audit-words]::after { display: none !important }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, noTapArea]
  const wordsHigh = el => {
    if (el.scrollHeight - el.clientHeight <= 2) return 0
    el.setAttribute('data-audit-words', '')
    const h = el.scrollHeight
    el.removeAttribute('data-audit-words')
    return h
  }

  const controls = []
  for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"], [role="combobox"], [role="tab"], [role="switch"]')) {
    if (!seen(el) || el.parentElement?.closest('button, a[href], [role="button"]') || design(el)) continue
    const tag = el.tagName.toLowerCase(), role = el.getAttribute('role') || '', type = (el.getAttribute('type') || '').toLowerCase()
    if (tag === 'textarea' || role === 'switch' || (tag === 'input' && !TEXTY.test(type) && !/^(submit|button|reset)$/.test(type))) continue
    const r = el.getBoundingClientRect(), text = words(el)
    let kind
    if ((tag === 'input' && TEXTY.test(type)) || tag === 'select' || role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') kind = 'field'
    else if (role === 'tab' || el.closest('[role="tablist"], [role="radiogroup"]')) kind = 'tab'
    else if (!text && el.querySelector('svg, img')) kind = 'icon'
    else if (!boxed(el)) kind = 'link'
    // A card or a list row that is one big link, not a button.
    else if (r.height > 72 || el.querySelector('h1, h2, h3, h4, p, img, table, ul') || text.length > 60) kind = 'card'
    else kind = r.height < 30 && r.width < vw * 0.5 && parseFloat(css(el).borderTopLeftRadius) >= r.height / 2 - 1 ? 'chip' : 'button'
    const [tw, th] = tap(el)
    const s = css(el)
    // Words taller than the pinned box they stand in (a label that wraps in a one-line button) are cut or run over its edge.
    const high = /^(button|tab|link)$/.test(kind) && el.clientHeight ? wordsHigh(el) : 0
    const cut = high - el.clientHeight > 2 ? { cut: high } : {}
    // An option of a segmented bar: the bar around it is the box that has the control height.
    const bar = el.parentElement?.matches('[role="group"], [role="radiogroup"], [role="tablist"]') ? el.parentElement.getBoundingClientRect() : null
    controls.push({ kind, h: round(r.height * 10) / 10, w: round(r.width), x: round(r.left), right: round(vw - r.right), y: round(r.top + scrollY), tap: [tw, th], font: parseFloat(s.fontSize), text: label(el), boxed: boxed(el), layer: layer(el), cls: cls(el), at: place(el), inline: s.display === 'inline', disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true', ...cut, ...(bar && bar.height > r.height + 1 ? { frame: round(bar.height * 10) / 10 } : {}) })
  }

  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(x => x !== noTapArea)

  // Controls that stand side by side: boxed ones of different heights in one line.
  const rows = []
  const line = controls.map((c, i) => ({ ...c, i })).filter(c => c.boxed && c.frame == null && /^(button|icon|field)$/.test(c.kind))
  const used = new Set()
  for (const a of line) {
    if (used.has(a.i)) continue
    const mates = line.filter(b => !used.has(b.i) && b.layer === a.layer && Math.abs((b.y + b.h / 2) - (a.y + a.h / 2)) < 10)
    mates.forEach(m => used.add(m.i))
    if (mates.length > 1) rows.push({ y: a.y, layer: a.layer, h: mates.map(m => m.h), text: mates.map(m => m.text || m.kind).slice(0, 6), right: Math.min(...mates.map(m => m.right)), left: Math.min(...mates.map(m => m.x)), at: a.at })
  }

  // The page's own blocks: the outermost drawn boxes at least two thirds of the screen wide, and what stands outside them.
  const main = document.querySelector('main') || document.querySelector('#main-content') || document.body
  const blocks = [], bare = [], cards = []
  const wide = el => el.getBoundingClientRect().width >= vw * 0.66
  const page = el => { const r = el.getBoundingClientRect(); return r.width >= vw - 1 && r.height > innerHeight * 0.9 }
  const walk = (el, depth) => {
    if (!seen(el) || design(el)) return
    const p = css(el).position
    if (p === 'fixed' || p === 'sticky' || el.getAttribute('role') === 'dialog') return
    const r = el.getBoundingClientRect()
    if (wide(el) && r.height >= 24 && boxed(el) && !page(el) && !flat(el) && !/^(button|a|input|select|textarea)$/i.test(el.tagName)) {
      const s = css(el)
      let inner = 0
      const deeper = (n, d) => { for (const c of n.children) { if (!seen(c)) continue; const hit = wide(c) && c.getBoundingClientRect().height >= 40 && boxed(c) && !flat(c) && !/^(button|a|input|select|textarea|label)$/i.test(c.tagName) && parseFloat(css(c).paddingLeft) >= 8; if (hit) inner = Math.max(inner, d + 1); if (d < 4) deeper(c, hit ? d + 1 : d) } }
      deeper(el, 0)
      blocks.push({ x: round(r.left), right: round(vw - r.right), top: round(r.top + scrollY), bottom: round(r.bottom + scrollY), pad: [round(parseFloat(s.paddingLeft)), round(parseFloat(s.paddingRight)), round(parseFloat(s.paddingTop))], radius: round(parseFloat(s.borderTopLeftRadius)), nested: inner, cls: cls(el), text: words(el).slice(0, 40) })
      return
    }
    // Boxes that share a line (KPI cards): their outer edges are the page's too.
    if (r.width >= vw * 0.28 && r.height >= 48 && boxed(el) && !/^(button|input|select|textarea)$/i.test(el.tagName) && parseFloat(css(el).borderTopLeftRadius) >= 4) { cards.push({ x: round(r.left), right: round(vw - r.right), top: round(r.top + scrollY), h: round(r.height), pad: round(parseFloat(css(el).paddingLeft)), radius: round(parseFloat(css(el).borderTopLeftRadius)), cls: cls(el).slice(0, 80) }); return }
    // Headings and running text standing on the page itself: their own left edge.
    if (/^(H1|H2|H3|P)$/.test(el.tagName) && words(el)) { bare.push({ tag: el.tagName.toLowerCase(), x: round(r.left), right: round(vw - r.right), top: round(r.top + scrollY), bottom: round(r.bottom + scrollY), align: css(el).textAlign, size: parseFloat(css(el).fontSize), text: words(el).slice(0, 50) }); return }
    if (depth < 24) for (const c of el.children) walk(c, depth + 1)
  }
  walk(main, 0)

  // Coloured notes: the outermost boxes with a tinted fill and a sentence in them, how many lines of words high, and
  // whether a button in them closes them (an "×" icon, or a close or dismiss label).
  const tinted = el => {
    const c = css(el).backgroundColor
    if (alpha(c) <= 0.05) return false
    const ok = /oklch\(\s*[\d.%]+\s+([\d.]+)/.exec(c)
    if (ok) return parseFloat(ok[1]) > 0.02
    const m = /rgba?\(([^)]+)\)/.exec(c)
    if (!m) return false
    const [r, g, b] = m[1].split(/[,/ ]+/).filter(Boolean).map(parseFloat)
    return Math.max(r, g, b) - Math.min(r, g, b) > 10
  }
  const CLOSE = /close|dismiss|hide|×|✕/i
  const closes = el => [...el.querySelectorAll('button, [role="button"]')].some(b => seen(b) && (!!b.querySelector('svg.lucide-x') || CLOSE.test(`${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''} ${words(b)}`)))
  const notes = []
  const noteIn = el => {
    for (const c of el.children) {
      if (notes.length >= 40 || !seen(c) || design(c) || c.matches('button, a[href], input, select, textarea, [role="button"], [role="dialog"], svg')) continue
      const r = c.getBoundingClientRect()
      if (r.width >= vw * 0.5 && r.height >= 24 && tinted(c) && words(c).length >= 20 && !c.querySelector('table, input, select, textarea')) {
        const s = css(c), t = c.querySelector('p') ?? c
        const lh = parseFloat(css(t).lineHeight) || parseFloat(css(t).fontSize) * 1.4 || 20
        notes.push({ y: round(r.top + scrollY), h: round(r.height), lines: round((r.height - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)) / lh), close: closes(c), role: c.getAttribute('role') || '', text: words(c).slice(0, 40), at: place(c), cls: cls(c) })
        continue
      }
      noteIn(c)
    }
  }
  noteIn(main)

  // Where the content starts: the first list, table, card, chat log or area marked data-content; else the first block
  // or card that is no note and no control bar. What stands above it is the page's top.
  const CONTENT = '[data-content], [role="log"], table, [data-list-card], [data-card]'
  const marked = [...main.querySelectorAll(CONTENT)].filter(el => seen(el) && layer(el) === 'page' && !design(el)).slice(0, 12).map(el => ({ top: round(el.getBoundingClientRect().top + scrollY), at: place(el), text: words(el).slice(0, 40) }))
  const boxes = [...blocks, ...cards].filter(b => !/(^|\s)(max-md:)?h-control(\s|$)/.test(b.cls ?? '') && !notes.some(n => n.y === b.top)).map(b => ({ top: b.top, at: b.cls, text: b.text ?? '' }))
  const tops = marked.length ? marked : boxes
  const content = tops.length ? tops.reduce((p, q) => (q.top < p.top ? q : p)) : null

  // Chips that are words, not controls (a status, a count): small pills with a fill or a border, above the content.
  const chips = []
  const end = content ? content.top : innerHeight
  for (const el of main.querySelectorAll('span, div, p, li')) {
    if (chips.length >= 120) break
    const r = el.getBoundingClientRect()
    if (r.top + scrollY >= end || r.height >= 30 || r.height < 12 || r.width > vw * 0.5) continue
    if (!seen(el) || el.closest('button, a[href], [role="button"], [role="tab"]') || design(el) || !boxed(el) || !words(el)) continue
    if (parseFloat(css(el).borderTopLeftRadius) < r.height / 2 - 1) continue
    chips.push({ y: round(r.top + scrollY), h: round(r.height), x: round(r.left), w: round(r.width), text: words(el).slice(0, 40), layer: layer(el), at: place(el) })
  }

  // Text under 12 px: a count per size, and the first few of each with their place.
  const small = {}, smallAt = []
  const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
  for (let n = texts.nextNode(); n; n = texts.nextNode()) {
    const el = n.parentElement
    if (!n.textContent.trim() || !el || !seen(el) || design(el)) continue
    const size = parseFloat(css(el).fontSize)
    if (size >= 12) continue
    small[size] = (small[size] || 0) + 1
    if (small[size] <= 3) smallAt.push({ size, text: n.textContent.trim().replace(/\s+/g, ' ').slice(0, 40), at: place(el), y: round(el.getBoundingClientRect().top + scrollY) })
  }
  const h1 = main.querySelector('h1')
  const bars = [...document.querySelectorAll('body *')].filter(el => css(el).position === 'fixed' && seen(el)).map(el => { const r = el.getBoundingClientRect(); return { top: round(r.top), bottom: round(innerHeight - r.bottom), h: round(r.height), w: round(r.width), cls: cls(el).split(' ').slice(0, 6).join(' ') } }).filter(b => b.w > vw * 0.5).slice(0, 6)
  return { vw, vh: innerHeight, content, chips, notes, height: document.documentElement.scrollHeight, h1: h1 && seen(h1) ? { x: round(h1.getBoundingClientRect().left), y: round(h1.getBoundingClientRect().top + scrollY), size: parseFloat(css(h1).fontSize), text: words(h1).slice(0, 60) } : null, controls: controls.slice(0, 600), rows: rows.slice(0, 80), blocks: blocks.slice(0, 120), cards: cards.slice(0, 120), bare: bare.slice(0, 80), small, smallAt: smallAt.slice(0, 40), bars }
}
