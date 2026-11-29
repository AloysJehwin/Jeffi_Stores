import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { QUICK_LINKS, QuickLinks } from '@controller/app/(controller)/controller/_components/overview/QuickLinks'

describe('QuickLinks', () => {
  it('renders one link per entry to the controller pages', () => {
    render(<QuickLinks />)
    const nav = within(screen.getByRole('navigation', { name: 'Quick links' }))
    expect(nav.getAllByRole('link')).toHaveLength(QUICK_LINKS.length)
    for (const l of QUICK_LINKS) expect(nav.getByRole('link', { name: l.label })).toHaveAttribute('href', l.href)
    expect(nav.getByRole('link', { name: 'Stores' })).toHaveAttribute('href', '/tenants?tab=list')
    expect(nav.getByRole('link', { name: 'Store status' })).toHaveAttribute('href', '/store-status')
  })

  it('marks only Stores as the primary action', () => {
    expect(QUICK_LINKS.filter(l => l.primary).map(l => l.label)).toEqual(['Stores'])
  })
})
