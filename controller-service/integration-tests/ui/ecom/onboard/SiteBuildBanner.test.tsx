import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', () => ({ studioGet: m.get }))

import SiteBuildBanner, { buildBannerHidden } from '@controller/app/(ecom)/ecom/onboard/_studio/SiteBuildBanner'

const plan = { pages: [{ key: 'store:home', label: 'Home', enabled: true }, { key: 'store:lookbook', label: 'Lookbook', enabled: true }] }
const progress = { page: 'store:lookbook', building: ['store:lookbook'], sections: { 'store:lookbook': { index: 1, total: 4, label: 'Story' } }, done: ['store:home'], failed: [], total: 2, at: '' }
const building = { allowance: {}, session: { status: 'building', plan, pages: { 'store:home': {} }, progress } }

beforeEach(() => m.get.mockReset())

describe('SiteBuildBanner', () => {
  it('shows how far the build has got and leads back to Your site', async () => {
    m.get.mockResolvedValue(building)
    const onOpen = vi.fn()
    const onView = vi.fn()
    render(<SiteBuildBanner onOpen={onOpen} onView={onView} />)
    expect(await screen.findByText('Building your site · 1 of 2 pages')).toBeInTheDocument()
    expect(screen.getByText('Designing Lookbook · Story (2 of 4)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Watch live' }))
    expect(onOpen).toHaveBeenCalled()
    expect(onView).toHaveBeenCalledWith(building)
  })

  it('stays out of the way on Your site', () => {
    render(<SiteBuildBanner hidden onOpen={() => {}} />)
    expect(m.get).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('is hidden on Your site and Review, and for a theme or the standard pages', () => {
    expect(buildBannerHidden('ai', 'bank')).toBe(false)
    expect(buildBannerHidden('ai', 'site')).toBe(true)
    expect(buildBannerHidden('ai', 'review')).toBe(true)
    expect(buildBannerHidden('theme', 'bank')).toBe(true)
    expect(buildBannerHidden('self', 'bank')).toBe(true)
  })

  it('shows nothing when no build is running', async () => {
    m.get.mockResolvedValue({ allowance: {}, session: { ...building.session, status: 'ready', pages: { 'store:home': {}, 'store:lookbook': {} } } })
    const { container } = render(<SiteBuildBanner onOpen={() => {}} />)
    await waitFor(() => expect(m.get).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
