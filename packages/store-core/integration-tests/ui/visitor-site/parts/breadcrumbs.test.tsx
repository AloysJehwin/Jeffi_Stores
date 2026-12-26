import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { renderBreadcrumbs } from '@/components/visitor/site/code/parts/taxonomy/server'

// Crumbs drawn one by one ({b => …}) sit in the theme's own row when the part is alone in it: the nav adds no box.
const ctx = (over: Record<string, unknown> = {}) => ({ page: 'brands', data: {}, renderItem: (c: any, i: number) => <span key={i}>{c.name}</span>, ...over }) as any

describe('Breadcrumbs', () => {
  it("lets the theme's row space crumbs drawn one by one, when the part is alone in it", async () => {
    const { container } = render(<>{await renderBreadcrumbs(ctx(), {})}</>)
    const nav = container.querySelector('nav')!
    expect(nav).toHaveClass('only:contents')
    expect(nav).not.toHaveClass('contents')
    expect(nav.querySelectorAll('span')).toHaveLength(2)
  })

  it('keeps a class given to the part itself', async () => {
    const { container } = render(<>{await renderBreadcrumbs(ctx(), { className: 'flex gap-3' })}</>)
    expect(container.querySelector('nav')).toHaveClass('flex', 'gap-3')
    expect(container.querySelector('nav')).not.toHaveClass('only:contents')
  })
})
