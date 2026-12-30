import { createElement, useId, type ReactNode } from 'react'
import { markDrawing, PAGE_PAINT, type MarkNode } from '@/lib/site/monogram'

// The site's mark (lib/site/monogram.ts) drawn in the page, in the page's own theme variables and display font: the
// same drawing as its tab icon. It fills the box className gives it; that box's rounding shapes it.

const camel = (k: string) => (k.includes('-') ? k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) : k)

function draw(n: MarkNode | string, key?: number): ReactNode {
  if (typeof n === 'string') return n
  const props: Record<string, unknown> = { key }
  for (const [k, v] of Object.entries(n.attrs)) props[camel(k)] = v
  if (n.style) props.style = Object.fromEntries(Object.entries(n.style).map(([k, v]) => [camel(k), v]))
  return createElement(n.tag, props, ...(n.children ?? []).map((c, i) => draw(c, i)))
}

export default function BusinessMark({ letters, className }: { letters: string; className?: string }) {
  const id = `mark-${useId().replace(/[^\w-]/g, '')}`
  return (
    <span aria-hidden="true" className={`block overflow-hidden ${className || 'h-10 w-10 rounded-lg'}`}>
      {draw(markDrawing(letters, PAGE_PAINT, { id, font: 'var(--font-display), system-ui, sans-serif' }))}
    </span>
  )
}
