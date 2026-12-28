import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import BusinessMark from '@/components/visitor/site/code/parts/showcase/BusinessMark'

// Drawn on the server, as the site's pages draw it.
const draw = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = html
  return box
}

describe('BusinessMark', () => {
  it('draws the letters in the page theme, hidden from screen readers, filling the box it is given', () => {
    const box = draw(renderToStaticMarkup(<BusinessMark letters="La" className="h-9 w-9 rounded-sm" />)).firstElementChild as HTMLElement
    expect(box.getAttribute('aria-hidden')).toBe('true')
    expect(box.className).toContain('overflow-hidden')
    expect(box.className).toContain('h-9 w-9 rounded-sm')
    expect(box.querySelector('svg text')?.textContent).toBe('La')
    expect(box.querySelector('stop')?.getAttribute('style')).toContain('var(--c-primary-500)')
  })

  it('keeps each drawing to its own gradient when two are on a page', () => {
    const root = draw(renderToStaticMarkup(<><BusinessMark letters="La" /><BusinessMark letters="La" /></>))
    const ids = [...root.querySelectorAll('linearGradient')].map(g => g.id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).not.toBe(ids[1])
    expect(root.querySelector('rect')?.getAttribute('style')).toContain(`url(#${ids[0]})`)
  })
})
