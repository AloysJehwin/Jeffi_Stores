import type { CodeNode } from '@/lib/site/code/ast'
import { codeLibrary } from '@/lib/site/code/library'
import { DECOR } from './interpret'

// Words over nothing. A heading whose list is empty goes with the list ("Follow along" without a profile), and a band
// of reviews goes without a review, whatever else it shows beside them. What says something by itself always stays.

/**
 * What a piece of a section holds:
 * title: a heading or label with nothing under it yet (h2, h3: one that is such a heading); text: a sentence.
 * shows: a list or a form with no title yet; list, reviews: one with nothing in it.
 * beside: a picture, a link, the store's name, a titled list; own: a form, a list of points, a fact, a longer text, an h1.
 * gone: words that were left out; lost: the section's title among them.
 */
type Kind = 'title' | 'h2' | 'h3' | 'text' | 'shows' | 'list' | 'reviews' | 'beside' | 'own' | 'gone' | 'lost'

const POINTS = new Set(['li', 'dl', 'table', 'details', 'blockquote', 'address'])
const REVIEWS = new Set(['Reviews', 'Testimonials'])
const LONGER_TEXT = 160

const of = (...kinds: (Kind | false)[]) => new Set(kinds.filter((k): k is Kind => !!k))
const childrenOf = (n: CodeNode): CodeNode[] => ('children' in n && Array.isArray(n.children) ? n.children : [])
const wordsOf = (n: CodeNode): string => (n.t === 'text' ? String(n.value ?? '') : childrenOf(n).map(wordsOf).join(''))
const onlyWords = (n: CodeNode): boolean => n.t === 'text' || (n.t === 'el' && childrenOf(n).every(onlyWords))

/** A single quote is an accent beside something else; more of them are what a band is about. */
const wall = (n: Extract<CodeNode, { t: 'cmp' }>) => REVIEWS.has(n.name) && !(n.props?.limit?.k === 'lit' && n.props.limit.v === 1)
/** The site's header, not a band's heading row: its bar says its own words beside the profiles. */
const isHeader = (n: CodeNode | undefined): boolean =>
  n?.t === 'el' ? n.tag === 'header' : n?.t === 'frag' ? childrenOf(n).some(isHeader) : n?.t === 'cmp' && isHeader(n.render?.body ?? childrenOf(n)[0])

function words(n: CodeNode): Set<Kind> {
  const text = wordsOf(n).trim()
  return of(text.length > LONGER_TEXT ? 'own' : /[.。।]$/.test(text) ? 'text' : !!text && 'title')
}

/**
 * Adds to `empty` (a section's data components with nothing to show) the elements that hold only words over them.
 * True when that leaves nothing of the section.
 */
export function wordsOverNothing(ast: unknown, empty: Set<unknown>): boolean {
  if (!empty.size || isHeader(ast as CodeNode)) return false
  // With a second h2 the section is about more than its reviews.
  const oneTopic = JSON.stringify(ast).split('"tag":"h2"').length < 3

  const join = (list: unknown[]) => new Set(list.flatMap(c => [...look(c)]))
  const box = (node: CodeNode, children: unknown[]): Set<Kind> => {
    const all = join(children)
    const has = (...kinds: Kind[]) => kinds.some(k => all.has(k))
    // Reviews under a label only: the heading above it is theirs too.
    const theirs = has('reviews') && !has('h2', 'h3') && 'reviews'
    if (has('title') && has('shows')) return of('beside', has('own') && 'own', theirs)
    const goes = has('title')
      ? !has('own') && ((has('reviews') && oneTopic) || (has('list', 'reviews') && !has('beside')))
      : has('lost')
        ? !has('own')
        : has('gone') && !has('text', 'shows', 'beside', 'own')
    if (!goes) return all
    empty.add(node)
    return of('gone', (has('lost') || (has('reviews') && has('h2') && oneTopic)) && 'lost', theirs)
  }
  const look = (n: unknown): Set<Kind> => {
    if (!n || typeof n !== 'object') return of()
    const node = n as CodeNode
    switch (node.t) {
      case 'text':
        return words(node)
      case 'expr':
        return of(node.value?.k === 'path' && node.value.path.join() === 'name' ? 'beside' : 'own')
      case 'each':
        return of('own')
      case 'cond':
        return new Set([...join([node.then, node.else]), 'beside'])
      case 'frag':
        return box(node, childrenOf(node))
      case 'el':
        if (node.tag === 'h1' || POINTS.has(node.tag)) return of('own')
        if (node.tag === 'a' || node.tag === 'img') return of('beside')
        if (/^h[2-6]$/.test(node.tag)) return new Set<Kind>([...join(childrenOf(node)), 'title', node.tag === 'h2' ? 'h2' : 'h3'])
        return node.tag === 'p' && onlyWords(node) ? words(node) : box(node, childrenOf(node))
      case 'cmp': {
        if (empty.has(node)) return of(wall(node) ? 'reviews' : 'list')
        if (codeLibrary().get(node.name)?.count) return of('shows')
        if (!DECOR.has(node.name)) return of('shows', 'own')
        if (node.name === 'Link' || node.name === 'Image' || node.name === 'BusinessPicture') return of('beside')
        if (node.name === 'AccordionItem' || node.name === 'Countdown') return of('own')
        return box(node, [...childrenOf(node), node.render?.body])
      }
      default:
        return of()
    }
  }
  const left = look(ast)
  return left.has('gone') && [...left].every(k => k === 'gone' || k === 'lost' || k === 'list' || k === 'reviews')
}
