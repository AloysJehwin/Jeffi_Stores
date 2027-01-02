import type { DetailSection } from '@controller/lib/slack/types'

// What a page shows, read from the page itself, so every page of the controller can go to Slack and nothing goes along
// that the member does not see: headings, figures (data-fact), fields (dl), tables and error notes. Forms, dialogs and
// anything under data-share-skip stay out.

const PARTS = 'h2, h3, [data-fact], dl, table, [role="alert"], [data-share-text]'
const SKIP = '[role="dialog"], [data-share-skip], form, nav, [aria-hidden="true"]'
const NO_TEXT = 'svg, button, input, select, textarea, script, style, [aria-hidden="true"], [data-share-skip]'
const MAX_ROWS = 20
const MAX_SECTIONS = 20
const MAX_FACTS = 40

const visible = (el: Element) => el.checkVisibility?.() ?? true

/** An element's words as shown, without icons, buttons and parts hidden at this width. */
export function textOf(el: Element): string {
  const out: string[] = []
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) out.push(n.textContent ?? '')
    else if (n instanceof Element && !n.matches(NO_TEXT) && visible(n)) {
      n.childNodes.forEach(walk)
      out.push(' ')
    }
  }
  el.childNodes.forEach(walk)
  return out.join('').replace(/\s+/g, ' ').replace(/ ([,.;:%)])/g, '$1').trim().slice(0, 1900)
}

function fields(dl: Element): [string, string][] {
  return [...dl.querySelectorAll('dt')].filter(visible).flatMap(dt => {
    const box = dt.parentElement!
    const dd = box.querySelectorAll(':scope > dt').length > 1 ? dt.nextElementSibling : box.querySelector(':scope > dd')
    const label = textOf(dt)
    const value = dd?.matches('dd') ? textOf(dd) : ''
    return label && value && value !== '-' ? [[label.slice(0, 200), value] as [string, string]] : []
  })
}

function table(el: Element): Pick<DetailSection, 'columns' | 'rows' | 'more'> | null {
  const heads = [...el.querySelectorAll('thead th')].map(textOf)
  const all = [...el.querySelectorAll('tbody tr')].filter(visible)
  // A column without a heading holds the row's buttons or its tick box.
  const keep = (i: number) => !heads.length || !!heads[i]
  const rows = all
    .slice(0, MAX_ROWS)
    .map(tr => [...tr.children].slice(0, 20).flatMap((td, i) => (keep(i) ? [textOf(td)] : [])))
    .filter(r => r.some(Boolean))
  if (!rows.length) return null
  return { ...(heads.length ? { columns: heads.slice(0, 20).filter(Boolean) } : {}), rows, ...(all.length > MAX_ROWS ? { more: all.length - MAX_ROWS } : {}) }
}

export function readPage(root: ParentNode): DetailSection[] {
  const out: DetailSection[] = []
  let at: DetailSection = {}
  const next = (s: DetailSection = {}) => {
    if (at.facts?.length || at.rows?.length || at.text) out.push(at)
    at = s
  }
  for (const el of root.querySelectorAll(PARTS)) {
    if (!visible(el) || el.closest(SKIP) || el.parentElement?.closest('table, dl, [data-fact]')) continue
    if (el.matches('h2, h3')) next({ heading: textOf(el).slice(0, 200) })
    else if (el.matches('[data-fact]')) {
      const value = textOf(el.querySelector('[data-fact-value]') ?? el)
      if (value) (at.facts ??= []).push([el.getAttribute('data-fact')!.slice(0, 200), value])
    } else if (el.matches('dl')) (at.facts ??= []).push(...fields(el))
    else if (el.matches('table')) {
      const t = table(el)
      if (!t) continue
      if (at.rows) next()
      Object.assign(at, t)
    } else {
      const text = textOf(el)
      if (!text) continue
      if (at.text) next()
      at.text = text
    }
    if (at.facts) at.facts = at.facts.slice(0, MAX_FACTS)
  }
  next()
  return out.slice(0, MAX_SECTIONS)
}
