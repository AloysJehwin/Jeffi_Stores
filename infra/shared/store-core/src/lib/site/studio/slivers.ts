import { splitClasses } from '../code/allow'
import type { CodeNode } from '../code/ast'
import { PLACE } from '../code/place'
import { at, literalClass } from '../code/screens'

// Text in a sliver: a child of a grid of many columns that was given none of its own gets one of them, and its words
// break letter by letter (lint.ts layoutNotes works out the widths).

/** Columns from which one of them is a sliver, and the least room text, a picture or a form is given in one, px. */
export const MANY_COLUMNS = 5
export const SLIVER_PX = 110

type Tag = Extract<CodeNode, { t: 'el' | 'cmp' }>

/** The one element a wrapper holds: through a fragment of one, and a condition with nothing else to show. */
function onlyChild(list: CodeNode[] | undefined): Tag | null {
  const kids = (list ?? []).filter(c => c && !(c.t === 'text' && !c.value.trim()))
  const c = kids.length === 1 ? kids[0] : null
  if (c?.t === 'frag') return onlyChild(c.children)
  if (c?.t === 'cond') return c.else ? null : onlyChild([c.then])
  return c?.t === 'el' || c?.t === 'cmp' ? c : null
}

/** An element's classes as it is drawn (null: built at render). A Reveal stands where the one element it holds would. */
export function drawnClasses(node: Tag): string[] | null {
  const own = literalClass(node.props?.className)
  if (own == null) return null
  const cls = splitClasses(own)
  if (node.t !== 'cmp' || node.name !== 'Reveal' || cls.some(c => PLACE.test(c))) return cls
  const inner = literalClass(onlyChild(node.children)?.props?.className)
  return inner ? [...cls, ...splitClasses(inner).filter(c => PLACE.test(c))] : cls
}

/** The grid itself places the child at this width: no column of its own to look for. */
export const placedElsewhere = (cls: string[], grid: string[], w: number): boolean =>
  !!at(cls, w, u => (/^(absolute|fixed)$|^col-(start|end|auto|\[)/.test(u) ? true : undefined)) || grid.some(c => /(^|:)(\*|\[&>)/.test(c))

const READ_PARTS = new Set(['BusinessPicture', 'LeadForm', 'Accordion', 'Tabs', 'Services', 'Testimonials', 'Faqs', 'Work'])
const LINE = 16

/** The first words it shows, when it holds something to read: a line of text, a heading or paragraph with the business's own words, a form, a list. */
export function reads(n: unknown, depth = 0): string | null {
  if (!n || typeof n !== 'object' || depth > 100) return null
  const node = n as CodeNode
  const any = (list: (CodeNode | undefined)[]) => list.reduce<string | null>((r, c) => r ?? reads(c, depth + 1), null)
  switch (node.t) {
    case 'text':
      return node.value.trim().length >= LINE ? `"${node.value.trim().slice(0, 40)}"` : null
    case 'el':
      return any(node.children) ?? (/^(h[1-4]|p|blockquote)$/.test(node.tag) && node.children.some(c => c?.t === 'expr') ? `<${node.tag}>` : null)
    case 'cmp':
      return READ_PARTS.has(node.name) ? `<${node.name}>` : any([...(node.children ?? []), node.render?.body])
    case 'frag':
      return any(node.children)
    case 'cond':
      return any([node.then, node.else])
    case 'each':
      return any([node.body])
    default:
      return null
  }
}

const SCREEN_OF: Record<number, string> = { 640: 'sm:', 768: 'md:', 1024: 'lg:', 1280: 'xl:', 1536: '2xl:' }

export const sliverNote = (what: string, cols: number, w: number, px: number): string =>
  `${what} stands in a single column of a grid of ${cols} on a ${w}px-wide screen, about ${Math.round(px)}px wide, so its words break letter by letter. Give the grid's direct child (also when that is a <Reveal>) columns of its own, such as ${SCREEN_OF[w] ?? ''}col-span-${Math.ceil(cols / 2)}; the spans of one row add up to ${cols}.`
