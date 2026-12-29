// Right-to-left mails. Mail programs ignore logical CSS (margin-inline-start…) and CSS isolation, so a finished
// mail is mirrored instead: left and right swap in its CSS and align attributes, and values that read left to right
// (amounts, numbers, addresses) get dir="ltr" on a span of their own. Only for a mail whose words are right to left.

// Languages written right to left (this package has no i18n dependency): Arabic among ours.
export const RTL_LANG = /^(ar|fa|he|ur)(-|$)/i
const RTL_LETTER = /[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/g
const LATIN_LETTER = /[A-Za-z]/g
// Marks a mirrored mail, so it is never mirrored twice.
export const RTL_MARK = '<!--mail-rtl-->'

/** True when the visible words of `html` are mostly in a right-to-left script (not just a name in them). */
export function readsRightToLeft(html: string): boolean {
  const text = html.replace(/<(style|title|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ')
  const rtl = text.match(RTL_LETTER)?.length ?? 0
  return rtl > 0 && rtl > (text.match(LATIN_LETTER)?.length ?? 0)
}

const SWAP: Record<string, string> = { left: 'right', right: 'left' }
const swapWord = (value: string) => value.replace(/\b(left|right)\b/gi, w => (w.toLowerCase() === 'left' ? 'right' : 'left'))

function sideProp(prop: string): string {
  const p = prop.toLowerCase()
  if (p === 'left' || p === 'right') return SWAP[p]
  if (/^(margin|padding|border)-(left|right)(-[a-z]+)?$/.test(p) || /^border-(top|bottom)-(left|right)-radius$/.test(p)) {
    return p.replace(/-(left|right)/, (_, side: string) => `-${SWAP[side]}`)
  }
  return prop
}

// Whitespace-separated values; rgb(1, 2, 3) stays one.
const parts = (value: string) => value.match(/[^\s(]*\([^)]*\)[^\s]*|\S+/g) ?? []

function fourSides(value: string): string {
  const v = parts(value)
  return v.length === 4 ? [v[0], v[3], v[2], v[1]].join(' ') : value
}

// tl tr br bl, mirrored: tr tl bl br.
function corners(value: string): string {
  const v = parts(value)
  if (v.length === 2) return `${v[1]} ${v[0]}`
  if (v.length === 3) return `${v[1]} ${v[0]} ${v[1]} ${v[2]}`
  if (v.length === 4) return `${v[1]} ${v[0]} ${v[3]} ${v[2]}`
  return value
}

function sideValue(prop: string, value: string): string {
  const p = prop.toLowerCase()
  const important = /\s*!important\s*$/i.exec(value)?.[0] ?? ''
  const core = important ? value.slice(0, -important.length) : value
  const lead = /^\s*/.exec(core)![0]
  const trail = /\s*$/.exec(core)![0]
  const bare = core.trim()
  let out = bare
  if (p === 'text-align' || p === 'float' || p === 'clear') out = swapWord(bare)
  else if (['margin', 'padding', 'border-width', 'border-color', 'border-style'].includes(p)) out = fourSides(bare)
  else if (p === 'border-radius') out = bare.split('/').map(s => corners(s.trim())).join(' / ')
  return out === bare ? value : `${lead}${out}${trail}${important}`
}

/** CSS (a style attribute or a <style> block) with left and right swapped. Nothing but those properties changes. */
export function mirrorCss(css: string): string {
  return css.replace(/(^|[{;\s])([a-zA-Z-]+)(\s*:)([^;{}]*)/g, (whole, pre: string, prop: string, colon: string, value: string) => {
    const name = sideProp(prop)
    const val = sideValue(prop, value)
    return name === prop && val === value ? whole : `${pre}${name}${colon}${val}`
  })
}

/** A finished mail mirrored: its <style> blocks, style attributes and align attributes. Words, URLs, colours stay. */
export function mirrorMail(html: string): string {
  return html
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open: string, css: string, close: string) => open + mirrorCss(css) + close)
    .replace(/<[a-zA-Z][^>]*>/g, tag =>
      tag
        .replace(/(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i, (_, attr: string, dq?: string, sq?: string) =>
          dq !== undefined ? `${attr}"${mirrorCss(dq)}"` : `${attr}'${mirrorCss(sq ?? '')}'`)
        .replace(/(\salign\s*=\s*)(["']?)(left|right)\2/i, (_, attr: string, q: string, side: string) => `${attr}${q}${SWAP[side.toLowerCase()]}${q}`))
}

// Values that read left to right: web and mail addresses, and runs of Latin letters, digits and signs holding a
// digit (amounts with any currency sign, order and tracking numbers, phone numbers, IBANs, dates). Not a run inside an
// entity (&#39;).
const LTR_VALUE = new RegExp(
  [
    String.raw`https?:\/\/[^\s<>"]+`,
    String.raw`www\.[^\s<>"]+`,
    String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`,
    String.raw`(?<![&#\w])[A-Za-z0-9+\-\/.,:#()\p{Sc}%_'\u00a0\u202f ]*\d[A-Za-z0-9+\-\/.,:#()\p{Sc}%_'\u00a0\u202f ]*`,
  ].join('|'),
  'gu',
)
const EDGE = /^[\s.,:;()]+|[\s.,:;()]+$/g

function isolate(text: string): string {
  return text.replace(LTR_VALUE, match => {
    const lead = /^[\s.,:;(]*/.exec(match)![0]
    const rest = match.slice(lead.length)
    const trail = /[\s.,:;)]*$/.exec(rest)![0]
    const core = rest.slice(0, rest.length - trail.length)
    // A bare number reads the same either way.
    if (!core || /^\d+$/.test(core) || core.replace(EDGE, '') === '') return match
    return `${lead}<span dir="ltr">${core}</span>${trail}`
  })
}

/** Each left-to-right value in the mail's body text wrapped in <span dir="ltr">; tags, head and styles untouched. */
export function isolateLtrValues(html: string): string {
  const start = html.search(/<body\b[^>]*>/i)
  const head = start < 0 ? '' : html.slice(0, start)
  const body = start < 0 ? html : html.slice(start)
  // Text between tags only; a <style> or <title> inside the body is left alone.
  return head + body.replace(/(<(style|title|script)\b[\s\S]*?<\/\2>)|(<[^>]*>)|([^<]+)/gi, (whole, skip?: string, _n?: string, tag?: string, text?: string) =>
    skip ?? tag ?? isolate(text ?? whole))
}

/** A finished mail for a right-to-left reader: dir on <html>, mirrored, values left to right. Done once. */
export function rightToLeftMail(html: string): string {
  if (html.includes(RTL_MARK)) return html
  const marked = html.replace(/<head>/i, `<head>${RTL_MARK}`)
  return isolateLtrValues(mirrorMail(marked))
}
