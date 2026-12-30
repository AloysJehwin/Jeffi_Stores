import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

// The RecentlyViewed code part: a preview's sample shown as it is; live, the browser's list sent to the server action,
// whose batch is drawn under its own heading; nothing to show hides the part's section.

const loadRecentlyViewed = vi.fn<(...a: any[]) => Promise<any>>()
vi.mock('@/components/visitor/site/code/parts/shopper/actions', () => ({ loadRecentlyViewed: (...a: any[]) => loadRecentlyViewed(...a) }))
vi.mock('@/components/visitor/SectionCarousel', () => ({
  default: (p: { children: any; ariaLabel: string }) => <div aria-label={p.ariaLabel}>{p.children}</div>,
}))

import RecentlyViewedPart from '@/components/visitor/site/code/parts/shopper/RecentlyViewedPart'

const batch = (kind: 'recent' | 'because', seedName: string | null = null) => ({
  kind,
  seedName,
  items: [
    { id: 'a', node: <span>Alpha</span> },
    { id: 'b', node: <span>Beta</span> },
  ],
  styles: null,
})

beforeEach(() => {
  loadRecentlyViewed.mockReset()
  localStorage.clear()
})

describe('RecentlyViewedPart', () => {
  it('shows a preview sample as it is, loading nothing', () => {
    render(<RecentlyViewedPart sectionId="s1" sample={batch('recent')} live={false} layout="grid" titleClassName="my-title" />)
    expect(screen.getByRole('heading', { name: 'Recently viewed' }).className).toBe('my-title')
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(loadRecentlyViewed).not.toHaveBeenCalled()
  })

  it("sends the browser's list and draws what comes back, headed for what it is", async () => {
    localStorage.setItem('jeffi_recently_viewed', JSON.stringify([{ id: 'r1' }, { id: 'r2' }, { name: 'no id' }]))
    loadRecentlyViewed.mockResolvedValue(batch('because', 'Lamp'))
    render(<RecentlyViewedPart sectionId="s1" limit={4} productId="p9" />)
    expect(await screen.findByRole('heading', { name: 'Because you viewed Lamp' })).toBeInTheDocument()
    expect(screen.getByLabelText('Because you viewed Lamp')).toHaveTextContent('AlphaBeta')
    expect(loadRecentlyViewed).toHaveBeenCalledWith(['r1', 'r2'], { limit: 4, exclude: 'p9', seed: 'p9' })
  })

  it('keeps its section hidden while there is nothing to show', async () => {
    loadRecentlyViewed.mockResolvedValue(null)
    const { container } = render(<RecentlyViewedPart sectionId="cs-abc" />)
    await waitFor(() => expect(loadRecentlyViewed).toHaveBeenCalled())
    expect(container.querySelector('style')?.textContent).toBe('[data-code-section="cs-abc"]{display:none}')
    expect(screen.queryByRole('heading')).toBeNull()
  })
})
