import type { PageKey } from '@jeffi/site-blocks'
import { CARD_PRODUCT, type CodeNode, type CodeValue } from './ast'
import { splitClasses } from './allow'
import { at, display, DISPLAY, fontOf, leadOf, MAX_W, pageWidth, parseClass, SCREEN, screenOf, space, utilOf } from './screens'

// What breaks a section on a phone, a tablet, a laptop or a wide screen, read from its classes without a browser:
// sideways scrolling, text cut off or run off the screen, tap targets too small for a thumb, pictures without a shape
// and actions only a mouse can reach. Only definite breakage, each a repair note naming the element, class and width.

// ── The checks ──────────────────────────────────────────────────────────────────────────────────────────────────────

const CHECK_AT = [360, 768, 1280, 1536]
const MOST = 6

type Tag = Extract<CodeNode, { t: 'el' | 'cmp' }>
/** An element and its classes: all of them (exact), or only the literal ones of a class built at render. */
type Frame = { node: Tag; cls: string[]; exact: boolean }

const lit = (v: CodeValue | undefined) => (v && v.k === 'lit' ? v.v : undefined)

function classesOf(v: CodeValue | undefined): { list: string[]; exact: boolean } {
  if (!v) return { list: [], exact: true }
  if (v.k === 'lit') return { list: typeof v.v === 'string' ? splitClasses(v.v) : [], exact: true }
  if (v.k === 'tpl') {
    const list: string[] = []
    v.parts.forEach((p, i) => {
      if (typeof p !== 'string') return
      const words = p.split(/\s+/)
      // A word touching a bound part is half a class.
      if (i > 0 && !/^\s/.test(p)) words.shift()
      if (i < v.parts.length - 1 && !/\s$/.test(p)) words.pop()
      list.push(...words.filter(Boolean))
    })
    return { list, exact: false }
  }
  if (v.k === 'cond') {
    const a = classesOf(v.then).list
    const b = classesOf(v.else).list
    return { list: a.filter(c => b.includes(c)), exact: false }
  }
  return { list: [], exact: false }
}
function frameOf(node: Tag): Frame {
  const { list, exact } = classesOf(node.props?.className)
  return { node, cls: list, exact }
}


const hiddenAt = (frames: Frame[], w: number) => frames.some(f => display(f.cls, w) === 'hidden')
const posAt = (c: string[], w: number) => at(c, w, u => (/^(static|fixed|absolute|relative|sticky)$/.test(u) ? u : undefined)) ?? 'static'
// Boxes whose content scrolls sideways on purpose: there a wide or unwrapped child is the point.
const SCROLLS = /^(overflow(-x)?-(auto|scroll)|snap-x)$/
const scroller = (f: Frame) =>
  (f.node.t === 'cmp' && (f.node.name === 'Marquee' || f.node.name === 'Carousel' || lit(f.node.props?.layout) === 'carousel')) || f.cls.some(c => SCROLLS.test(utilOf(c)))
const clipsAt = (f: Frame, w: number) =>
  scroller(f) || at(f.cls, w, u => (/^overflow(-x)?-(hidden|clip)$/.test(u) ? true : /^overflow(-x)?-visible$/.test(u) ? false : undefined)) === true
const cuts = (n: Tag) => classesOf(n.props?.className).list.some(c => /^(truncate|line-clamp-\d+)$/.test(utilOf(c)))
const stretched = (f: Frame) => f.cls.some(c => /^(after|before):absolute$/.test(c)) && f.cls.some(c => /^(after|before):inset-0$/.test(c))

// Bound fields that can run long: names, titles and running text (prices, counts and ratings stay short).
const LONG = new Set(['name', 'title', 'subtitle', 'tagline', 'description', 'shortDescription', 'excerpt', 'story', 'about', 'address', 'comment', 'body', 'text', 'headline', 'productName', 'parentName', 'term', 'message'])
type Words = { typed: string; path: string | null; long: string | null }
const pathName = (v: Extract<CodeValue, { k: 'path' }>) => [v.root === CARD_PRODUCT ? 'p' : v.root, ...v.path].join('.')

function read(v: CodeValue | undefined, out: Words, depth = 0): void {
  if (!v || depth > 20) return
  if (v.k === 'lit') {
    if (typeof v.v === 'string') out.typed += ` ${v.v}`
  } else if (v.k === 'path') {
    out.path ??= pathName(v)
    if (!out.long && LONG.has(v.path[v.path.length - 1] ?? '')) out.long = pathName(v)
  } else if (v.k === 'tpl') v.parts.forEach(p => (typeof p === 'string' ? (out.typed += p) : read(p, out, depth + 1)))
  else if (v.k === 'sum') {
    read(v.a, out, depth + 1)
    read(v.b, out, depth + 1)
  } else if (v.k === 'cond') {
    read(v.then, out, depth + 1)
    read(v.else, out, depth + 1)
  }
}

/** The text an element shows: typed words, the first bound field, and the first that can run long. `skip` leaves a subtree out. */
function words(n: unknown, skip: (x: Tag) => boolean, out: Words = { typed: '', path: null, long: null }, depth = 0): Words {
  if (!n || typeof n !== 'object' || depth > 200) return out
  const node = n as CodeNode
  const all = (list: unknown) => Array.isArray(list) && list.forEach(c => words(c, skip, out, depth + 1))
  switch (node.t) {
    case 'text':
      out.typed += ` ${node.value}`
      break
    case 'expr':
      read(node.value, out)
      break
    case 'el':
    case 'cmp':
      if (depth > 0 && skip(node)) break
      all(node.children)
      if (node.t === 'cmp' && node.render) words(node.render.body, skip, out, depth + 1)
      break
    case 'frag':
      all(node.children)
      break
    case 'cond':
      words(node.then, skip, out, depth + 1)
      words(node.else, skip, out, depth + 1)
      break
    case 'each':
      words(node.body, skip, out, depth + 1)
  }
  return out
}
const typedOf = (w: Words) => w.typed.replace(/\s+/g, ' ').trim()

function iconIn(n: unknown, depth = 0): string | null {
  if (!n || typeof n !== 'object' || depth > 50) return null
  const node = n as CodeNode
  if (node.t === 'cmp' && node.name === 'Icon') return String(lit(node.props?.name) ?? '') || null
  const kids = node.t === 'el' || node.t === 'cmp' || node.t === 'frag' ? node.children : node.t === 'cond' ? [node.then] : node.t === 'each' ? [node.body] : []
  for (const c of kids ?? []) {
    const hit = iconIn(c, depth + 1)
    if (hit) return hit
  }
  return null
}

/** How a note names an element: its tag with its text, bound field or icon. */
function label(f: Frame): string {
  const n = f.node
  const tag = `<${n.t === 'el' ? n.tag : n.name}>`
  if (n.t === 'cmp' && n.name === 'Image') {
    const src = n.props?.src
    return src?.k === 'path' ? `${tag} of {${pathName(src)}}` : tag
  }
  const w = words(n, () => false)
  const own = n.t === 'cmp' ? lit(n.props?.label) : undefined
  const typed = typeof own === 'string' && own ? own : typedOf(w)
  if (typed) return `${tag} "${typed.length > 30 ? `${typed.slice(0, 28).trim()}…` : typed}"`
  if (w.path) return `${tag} showing {${w.path}}`
  const icon = iconIn(n)
  return icon ? `${tag} with the ${icon} icon` : tag
}

// 1. A fixed width wider than the page at a width.
/** The width an element holds at a page width: w- (basis- in a flex row) capped by max-w-, and min-w-, which beats both. */
function widthAt(f: Frame, parent: Frame | undefined, w: number): { px: number; token: string } | null {
  const c = f.cls
  const pick = (re: RegExp) => at(c, w, (u, token) => (re.test(u) ? { u, token } : undefined))
  const row = !!parent && /flex$/.test(display(parent.cls, w)) && !/^flex-col/.test(at(parent.cls, w, u => (/^flex-(row|col)(-reverse)?$/.test(u) ? u : undefined)) ?? '')
  const rigid = at(c, w, u => (/^(shrink-0|flex-shrink-0|flex-none)$/.test(u) ? true : /^(shrink|flex-shrink|flex-1|flex-auto|flex-initial)$/.test(u) ? false : undefined)) === true
  let best: { px: number; token: string } | null = null
  // A flex item that may shrink fits its row whatever its width says.
  if (!row || rigid) {
    const src = (row && pick(/^basis-/)) || pick(/^w-/)
    const px = src ? space(src.u.replace(/^(w|basis)-/, '')) : undefined
    if (src && px) {
      const cap = pick(/^max-w-/)
      const v = cap?.u.slice(6) ?? 'none'
      const limit = v === 'full' || /^\[\d+(\.\d+)?%\]$/.test(v) || /^\d+\/\d+$/.test(v) ? pageWidth(w) : (MAX_W[v] ?? space(v) ?? Infinity)
      best = { px: Math.min(px, limit), token: px <= limit ? src.token : cap!.token }
    }
  }
  const min = pick(/^min-w-/)
  const floor = min ? space(min.u.slice(6)) : undefined
  if (min && floor && floor > (best?.px ?? 0)) best = { px: floor, token: min.token }
  return best
}

function wideNote(f: Frame, chain: Frame[], all: Frame[]): string | null {
  const parent = chain[chain.length - 1]
  for (const w of CHECK_AT) {
    if (hiddenAt(all, w)) continue
    const pos = posAt(f.cls, w)
    // A fixed layer never scrolls the page; an absolute one in a clipped box is only cut.
    if (pos === 'fixed' || (pos === 'absolute' && chain.some(a => clipsAt(a, w)))) continue
    const wide = widthAt(f, parent, w)
    if (!wide || wide.px <= pageWidth(w) + 1) continue
    const px = Math.round(wide.px)
    const from = Object.entries(SCREEN).find(([, s]) => pageWidth(s) >= px)?.[0]
    return `At ${w}px the ${label(f)} is ${px}px wide ("${wide.token}") but the page has about ${pageWidth(w)}px across, so it runs off the screen: make it fluid (w-full max-w-[${px}px])${from ? ` or set that width from ${from}: up` : ''}.`
  }
  const vw = f.cls.find(c => /^(min-)?w-(screen|\[100vw\])$/.test(utilOf(c)))
  if (vw && !f.cls.some(c => utilOf(c) === 'max-w-full') && posAt(f.cls, 1280) !== 'fixed' && !chain.some(a => clipsAt(a, 1280)))
    return `At every width the ${label(f)} uses "${vw}", the whole window with its scrollbar and without the padding around it, so the page scrolls sideways: use w-full instead.`
  return null
}

// 2. An absolute decoration pushed out of its box, with nothing to clip it.
function pushAt(c: string[], w: number): { px: number; token: string } | null {
  const side = (re: RegExp) => at(c, w, (u, token) => (re.test(u) ? { u, token } : undefined))
  const left = side(/^-?left-/) ?? side(/^-?(inset-x|start)-/) ?? side(/^-?inset-(?!y-)/)
  const right = side(/^-?right-/) ?? side(/^-?(inset-x|end)-/) ?? side(/^-?inset-(?!y-)/)
  const out = (s: { u: string } | undefined) => {
    if (!s) return 0
    const v = s.u.replace(/^-?(left|right|inset-x|inset|start|end)-/, '')
    if (!s.u.startsWith('-') && !v.startsWith('[-')) return 0
    return space(v.replace(/^\[-/, '[')) ?? 999
  }
  let best: { px: number; token: string } | null = null
  for (const s of [left, right]) if (s && out(s) > (best?.px ?? 0)) best = { px: out(s), token: s.token }
  const tx = side(/^-?translate-x-/)
  if (tx && tx.u !== 'translate-x-0') {
    const v = tx.u.replace(/^-?translate-x-/, '')
    const neg = tx.u.startsWith('-')
    const centred = neg && v === '1/2' && left?.u === 'left-1/2'
    // Moved further out past the edge it is pinned to.
    const outward = neg ? !!left && !right && !centred : !!right && !left
    const px = space(v) ?? 999
    if (outward && px > (best?.px ?? 0)) best = { px, token: tx.token }
  }
  return best
}

function pushedNote(f: Frame, chain: Frame[], all: Frame[]): string | null {
  for (const w of [360, 768]) {
    if (posAt(f.cls, w) !== 'absolute' || hiddenAt(all, w)) continue
    const push = pushAt(f.cls, w)
    if (!push || push.px <= 16) continue
    if (!chain.every(a => a.exact) || chain.some(a => clipsAt(a, w))) return null
    return `At ${w}px the ${label(f)} sits ${push.px >= 999 ? 'partly' : `about ${push.px}px`} outside its box ("${push.token}") and nothing clips it, so the page scrolls sideways: add overflow-hidden (or overflow-x-clip) to the section around it, or keep it inside its box on small screens.`
  }
  return null
}

// 3. Long or bound text kept on one line, outside a scroller.
function nowrapNote(f: Frame): string | null {
  const ws = at(f.cls, 360, (u, token) => (/^(whitespace-\S+|text-(nowrap|wrap|balance|pretty))$/.test(u) ? { u, token } : undefined))
  if (!ws || !/^(whitespace-nowrap|text-nowrap)$/.test(ws.u) || at(f.cls, 360, u => (/^(truncate|text-ellipsis|line-clamp-\d+)$/.test(u) ? true : undefined))) return null
  const t = words(f.node, cuts)
  if (!t.long && typedOf(t).length <= 30) return null
  return `At 360px the ${label(f)} has "${ws.token}", so a long ${t.long ? `{${t.long}}` : 'line'} runs off the screen: let it wrap below sm: (sm:${ws.u}), or cut it with truncate or line-clamp-2.`
}

// 4. Four or more equal columns of text on a phone.
function colsNote(f: Frame): string | null {
  if (f.node.t !== 'el' || !display(f.cls, 360).endsWith('grid')) return null
  const g = at(f.cls, 360, (u, token) => (u.startsWith('grid-cols-') ? { u, token } : undefined))
  const m = g && (/^grid-cols-(\d+)$/.exec(g.u) ?? /^grid-cols-\[repeat\((\d+),/.exec(g.u))
  const cols = m ? Number(m[1]) : 0
  if (cols < 4) return null
  const t = words(f.node, () => false)
  if (!t.path && !typedOf(t)) return null
  const gap = at(f.cls, 360, u => (u.startsWith('gap-x-') ? space(u.slice(6)) : undefined)) ?? at(f.cls, 360, u => (/^gap-(?!y-)/.test(u) ? space(u.slice(4)) : undefined)) ?? 0
  const each = Math.round((pageWidth(360) - (cols - 1) * gap) / cols)
  return `At 360px the ${label(f)} splits into ${cols} columns ("${g!.token}") about ${each}px wide, too narrow for its text: use grid-cols-2 below sm: and ${cols} columns from md: up (md:grid-cols-${cols}).`
}

// 5. A control under 44px tall on a phone.
/** The font size and line height an element ends up with at a width, inherited down its chain. */
function lineAt(frames: Frame[], w: number): { fs: number; lh: number } {
  let fs = 16
  let lh = 24
  for (const f of frames) {
    const t = at(f.cls, w, fontOf)
    if (t) {
      fs = t.fs
      lh = t.lh
    }
    const l = at(f.cls, w, u => (u.startsWith('leading-') ? leadOf(u.slice(8), fs) : undefined))
    if (l !== undefined) lh = l
  }
  return { fs, lh }
}

const ICON_PX: Record<string, number> = { xs: 14, sm: 16, md: 24, lg: 32, xl: 48 }
const INLINE = /^(span|strong|em|b|i|u|s|small|mark|sup|sub|abbr|time|code|del|ins|br)$/
/** The height of one line of text and icons; undefined when the content holds blocks (pictures, paragraphs). */
function lineOf(list: unknown, lh: number, depth = 0): number | undefined {
  let h = 0
  for (const c of Array.isArray(list) ? (list as CodeNode[]) : []) {
    const v = inlineOf(c, lh, depth)
    if (v === undefined) return undefined
    h = Math.max(h, v)
  }
  return h
}
function inlineOf(c: CodeNode, lh: number, depth: number): number | undefined {
  if (!c || depth > 50) return undefined
  switch (c.t) {
    case 'text':
      return c.value.trim() ? lh : 0
    case 'expr':
      return lh
    case 'frag':
      return lineOf(c.children, lh, depth + 1)
    case 'cond': {
      const a = inlineOf(c.then, lh, depth + 1)
      const b = c.else ? inlineOf(c.else, lh, depth + 1) : 0
      return a === undefined || b === undefined ? undefined : Math.max(a, b)
    }
    case 'each':
      return inlineOf(c.body, lh, depth + 1)
    case 'cmp': {
      if (c.name !== 'Icon') return undefined
      const own = at(classesOf(c.props?.className).list, 360, u => (/^(h|size)-/.test(u) ? space(u.replace(/^(h|size)-/, '')) : undefined))
      return own ?? ICON_PX[String(lit(c.props?.size) ?? 'md')] ?? 24
    }
    case 'el': {
      if (!INLINE.test(c.tag)) return undefined
      const own = at(classesOf(c.props?.className).list, 360, fontOf)
      return lineOf(c.children, Math.max(lh, own?.lh ?? 0), depth + 1)
    }
  }
  return undefined
}

const CONTROL_BG = /^bg-(?!(transparent|none|inherit|current|clip-|cover|contain|auto|center|top|bottom|left|right|no-repeat|repeat|fixed|local|scroll|origin-|blend-|opacity-))/
/** A link drawn as a button: a fill, an outline, a ring, a pill, or only an icon. */
function looksLikeControl(f: Frame): boolean {
  const base = f.cls.map(screenOf).filter(s => s && s.min === 0 && s.max > 360).map(s => s!.util)
  if (base.some(u => CONTROL_BG.test(u) || /^border(-\d+)?$/.test(u) || /^ring(-\d+)?$/.test(u))) return true
  if (base.includes('rounded-full') && base.some(u => /^(px|p)-/.test(u))) return true
  const t = words(f.node, () => false)
  return !t.path && !typedOf(t) && !!iconIn(f.node)
}

/** A control's height at 360px: its fixed height, else its padding, border and one line of content; undefined when unsure. */
function tapHeight(f: Frame, all: Frame[]): number | undefined {
  const c = f.cls
  const w = 360
  const size = (re: RegExp, cut: RegExp) => at(c, w, u => (re.test(u) ? (space(u.replace(cut, '')) ?? null) : undefined))
  const fixed = size(/^(h|size)-/, /^(h|size)-/)
  const min = size(/^min-h-/, /^min-h-/)
  if (fixed === null || min === null) return undefined
  if (fixed !== undefined) return Math.max(fixed, min ?? 0)
  // pt- beats py- beats p- whatever their order; a value it can't read leaves the height unknown.
  const pad = (side: 't' | 'b') => [size(new RegExp(`^p${side}-`), /^p[tb]-/), size(/^py-/, /^py-/), size(/^p-/, /^p-/)].find(v => v !== undefined) ?? 0
  const top = pad('t')
  const bottom = pad('b')
  if (top === null || bottom === null) return undefined
  const border = at(c, w, u => (/^border(-\d+)?$/.test(u) ? (u === 'border' ? 1 : Number(u.slice(7))) : undefined)) ?? 0
  const { fs, lh } = lineAt(all, w)
  const n = f.node
  let content: number | undefined
  if (n.t === 'cmp' && (n.name === 'QuickAdd' || n.name === 'WishlistToggle')) {
    const text = lit(n.props?.label)
    content = (n.name === 'QuickAdd' ? text !== '' : !!text) ? lh : fs * 1.1
  } else {
    content = lineOf(n.children, lh)
    if (content === undefined) return undefined
    // Outside a flex box a line is never shorter than its line height.
    if (!/flex$|grid$/.test(display(c, w)) && content) content = Math.max(content, lh)
  }
  return Math.max(min ?? 0, top + bottom + content + 2 * border)
}

function tapNote(f: Frame, chain: Frame[], all: Frame[]): string | null {
  const n = f.node
  const part = n.t === 'cmp' && (n.name === 'QuickAdd' || n.name === 'WishlistToggle')
  // The parts' own default classes are already big enough; only a className given here is checked.
  if (!((n.t === 'el' && n.tag === 'a') || (n.t === 'cmp' && n.name === 'Link') || (part && f.cls.length))) return null
  if (stretched(f) || hiddenAt(all, 360)) return null
  const parent = chain[chain.length - 1]?.node
  // A link in running text is read, not aimed at.
  if (parent?.t === 'el' && /^(p|li|span|small|dd|td|figcaption)$/.test(parent.tag) && parent.children?.some(c => c.t === 'text' && c.value.trim())) return null
  if (!part && !looksLikeControl(f)) return null
  const h = tapHeight(f, all)
  if (h === undefined || h >= 44 - 0.01) return null
  return `At 360px the ${label(f)} is about ${Math.round(h)}px tall: make it at least 44px (min-h-11 or py-3).`
}

// 6. A fixed height that clips text.
function heightNote(f: Frame, all: Frame[]): string | null {
  if (f.node.t === 'cmp' && (f.node.name === 'Image' || f.node.name === 'Icon')) return null
  for (const w of CHECK_AT) {
    if (hiddenAt(all, w)) continue
    const h = at(f.cls, w, (u, token) => (/^(h|size)-/.test(u) ? { px: space(u.replace(/^(h|size)-/, '')), token } : undefined))
    if (!h?.px) continue
    const clip = at(f.cls, w, u => (/^overflow(-y)?-(hidden|clip)$/.test(u) ? true : /^overflow(-y)?-(visible|auto|scroll)$/.test(u) ? false : undefined))
    if (!clip || at(f.cls, w, u => (/^(truncate|line-clamp-\d+)$/.test(u) ? true : undefined))) continue
    // Text that cuts itself (truncate, line-clamp) or scrolls is fine.
    const t = words(f.node, x => cuts(x) || scroller(frameOf(x)))
    if (!t.long && typedOf(t).length <= 12) return null
    const fix = h.token.replace(/(^|:)!?(h|size)-/, '$1min-h-')
    return `At ${w}px the ${label(f)} has a fixed height ("${h.token}") with overflow-hidden, so its ${t.long ? `{${t.long}}` : 'text'} is cut off when it runs longer: use ${fix} instead, or clamp the text itself (line-clamp-2).`
  }
  return null
}

// 7. Display type too big for a phone on text that can be long.
function bigNote(f: Frame): string | null {
  const big = at(f.cls, 360, (u, token) => {
    const t = fontOf(u)
    return t ? { fs: t.fs, token } : undefined
  })
  if (!big || big.fs < 60) return null
  // A child with its own size is judged on its own.
  const t = words(f.node, x => !!at(classesOf(x.props?.className).list, 360, fontOf))
  if (!t.long && typedOf(t).length <= 12) return null
  return `At 360px the ${label(f)} is set in ${big.token} (${big.fs}px), so a long word runs off the screen: start at text-4xl and step up from sm: or md: (md:${utilOf(big.token)}), or add break-words.`
}

// 8. A picture without a shape.
const shaped = (c: string[]) => c.some(x => /^(aspect-(?!auto)|max-h-|min-h-)/.test(utilOf(x)) || (/^(h|size)-/.test(utilOf(x)) && space(utilOf(x).replace(/^(h|size)-/, '')) !== undefined))
function imageNote(f: Frame, chain: Frame[]): string | null {
  const n = f.node
  const part = n.t === 'cmp' && n.name === 'Image'
  if (!part && !(n.t === 'el' && n.tag === 'img')) return null
  const aspect = part ? lit(n.props?.aspect) : undefined
  if ((aspect != null && aspect !== 'auto') || !f.exact) return null
  // An absolute picture fills its positioned box, whatever shape the box takes; so does one at full height in an
  // absolute box close above it (a tile's or a hero's backdrop).
  if (f.cls.some(c => utilOf(c) === 'absolute')) return null
  if (f.cls.some(c => /^(h|size)-full$/.test(utilOf(c))) && chain.slice(-4).some(b => b.cls.some(c => utilOf(c) === 'absolute'))) return null
  const own = f.cls.filter(c => !/^min-h-/.test(utilOf(c)))
  const boxes = chain.slice(-2)
  if (shaped(own) || boxes.some(b => !b.exact || shaped(b.cls))) return null
  return `At every width the ${label(f)} has no fixed shape (${part ? 'aspect="auto" and ' : ''}no aspect-* on it or its box), so pictures of other sizes jump and cards come out uneven: give it ${part ? 'aspect="4:5" (or "1:1", "16:9")' : 'a box with aspect-[4/5]'}.`
}

// 9. An action that only shows on hover.
const HOVER = /^(group-|peer-)?hover(\/[\w-]+)?$/
const FOCUS = /^(group-|peer-)?focus(-within|-visible)?(\/[\w-]+)?$/
const HIDES: [RegExp, (u: string) => boolean, RegExp][] = [
  [/^opacity-\d+$/, u => u === 'opacity-0', /^opacity-(?!0$)\d+$/],
  [/^(visible|invisible|collapse)$/, u => u !== 'visible', /^visible$/],
  [/^-?translate-[xy]-/, u => /^-?translate-[xy]-full$/.test(u), /^-?translate-[xy]-0$/],
  [DISPLAY, u => u === 'hidden', /^(?!hidden$)/],
]
/** Hidden at a width until hovered: the hiding class, the hover class that shows it, and whether focus shows it too. */
function hoverOnly(c: string[], w: number): { base: string; reveal: string; focus: boolean; display: boolean } | null {
  const tokens = c.map(token => ({ token, t: parseClass(token) })).filter(({ t }) => t.states.length && t.min <= w && w < t.max)
  for (const [family, hides, shows] of HIDES) {
    const base = at(c, w, (u, token) => (family.test(u) ? { u, token } : undefined))
    if (!base || !hides(base.u)) continue
    const live = tokens.filter(({ t }) => family.test(t.util) && shows.test(t.util))
    const reveal = live.find(({ t }) => t.states.some(s => HOVER.test(s)))
    if (reveal) return { base: base.token, reveal: reveal.token, focus: live.some(({ t }) => t.states.some(s => FOCUS.test(s))), display: family === DISPLAY }
  }
  return null
}

const ACTIONS = new Set(['Link', 'QuickAdd', 'WishlistToggle', 'AddToCart', 'BuyNow', 'WishlistButton'])
function hoverNote(f: Frame, all: Frame[]): string | null {
  const n = f.node
  if (!((n.t === 'el' && n.tag === 'a') || (n.t === 'cmp' && ACTIONS.has(n.name))) || stretched(f)) return null
  for (const w of CHECK_AT) {
    let hit: ReturnType<typeof hoverOnly> = null
    let gone = false
    for (const x of all) {
      const h = hoverOnly(x.cls, w)
      hit ??= h
      // Hidden at this width whatever the pointer does (hidden lg:flex): nothing to reach here.
      if (display(x.cls, w) === 'hidden' && !h?.display) gone = true
    }
    if (gone || !hit || (w >= 1280 && hit.focus)) continue
    return w < 1024
      ? `At ${w}px the ${label(f)} only shows on hover ("${hit.base}" until "${hit.reveal}"), and touch screens have no hover, so shoppers there never see it: keep it visible below lg: and hide it only from lg: up, shown on hover and on focus (lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100).`
      : `At ${w}px the ${label(f)} only shows on hover ("${hit.base}" until "${hit.reveal}"), so keyboard users never reach it: show it on focus too (group-focus-within:opacity-100).`
  }
  return null
}

const KINDS = ['wide', 'pushed', 'cols', 'nowrap', 'big', 'tap', 'hover', 'height', 'image'] as const

/**
 * What breaks a section at 360, 768, 1280 or 1536px wide, as repair notes (at most six, worst first): fixed widths wider
 * than the page, decorations pushed out of an unclipped box, four or more columns of text on a phone, bound text kept on
 * one line, display type on long text, tap targets under 44px, actions shown only on hover, fixed heights that clip
 * text and pictures without a shape.
 */
export function responsiveNotes(ast: unknown, page?: PageKey | null): string[] {
  const found = new Map(KINDS.map(k => [k, new Set<string>()] as const))
  const add = (k: (typeof KINDS)[number], note: string | null) => note && found.get(k)!.add(note)
  const walk = (n: unknown, chain: Frame[], depth: number): void => {
    if (!n || typeof n !== 'object' || depth > 200) return
    const node = n as CodeNode
    if (node.t === 'frag') return node.children?.forEach(c => walk(c, chain, depth + 1))
    if (node.t === 'cond') return (walk(node.then, chain, depth + 1), walk(node.else, chain, depth + 1))
    if (node.t === 'each') return walk(node.body, chain, depth + 1)
    if (node.t !== 'el' && node.t !== 'cmp') return
    const f = frameOf(node)
    const all = [...chain, f]
    const free = !chain.some(scroller)
    if (free) add('wide', wideNote(f, chain, all))
    add('pushed', pushedNote(f, chain, all))
    if (free && !scroller(f) && !hiddenAt(all, 360)) {
      add('cols', colsNote(f))
      add('nowrap', nowrapNote(f))
    }
    if (!hiddenAt(all, 360)) add('big', bigNote(f))
    if (page !== 'announcement') add('tap', tapNote(f, chain, all))
    add('hover', hoverNote(f, all))
    add('height', heightNote(f, all))
    add('image', imageNote(f, chain))
    node.children?.forEach(c => walk(c, all, depth + 1))
    if (node.t === 'cmp' && node.render) walk(node.render.body, all, depth + 1)
  }
  walk(ast, [], 0)
  return KINDS.flatMap(k => [...found.get(k)!]).slice(0, MOST)
}
