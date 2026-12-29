import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import { codeLiterals } from '@/lib/site/code/literals'
import { wordy, type WordSection, type WordSlot } from '@/lib/site/studio'

// The words a visitor reads in a page's code sections (literals, picture descriptions), as the page check (qa.ts) reads
// them: one language on the page.

// A value written right beside a JSX text ({b.name} after "Hello from "); string literals have none.
function beside(source: string, at: number): Pick<WordSlot, 'before' | 'after'> {
  if (/["'`]/.test(source[at] ?? '')) return {}
  const ends = [source.indexOf('<', at), source.indexOf('{', at)].filter(i => i >= 0)
  const end = ends.length ? Math.min(...ends) : -1
  const expr = (open: number) => {
    const close = source.indexOf('}', open)
    const e = close > open ? source.slice(open + 1, close).trim() : ''
    return e && e.length <= 40 && !/[{<]/.test(e) ? e : 'a value'
  }
  const after = end >= 0 && source[end] === '{' ? expr(end) : undefined
  const open = source[at - 1] === '}' ? source.lastIndexOf('{', at - 1) : -1
  const before = open >= 0 ? expr(open) : undefined
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) }
}

/** The words of a page's shown code sections. */
export function wordSections(doc: PageDoc): WordSection[] {
  const out: WordSection[] = []
  for (const id of doc.order) {
    const b = doc.blocks[id]
    if (b?.type !== 'code_section' || b.visibility?.hidden) continue
    const source = String(b.props.source ?? '')
    const words = codeLiterals(source)
      .filter(l => (l.kind === 'text' || l.kind === 'alt') && wordy(l.value))
      .map(l => ({ id: l.id, label: l.label, value: l.value, ...(l.kind === 'text' ? beside(source, Number(l.id)) : {}) }))
    if (words.length) out.push({ id, label: String(b.props.label ?? 'Section'), words })
  }
  return out
}
