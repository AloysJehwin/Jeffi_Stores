import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({ api: (...a: any[]) => apiMock(...a) }))

import { PromotionsProvider, usePromotions } from '@/components/admin/social/promotions-context'

function Probe() {
  const { byPost, reload } = usePromotions()
  return (
    <div>
      <span data-testid="p1">{(byPost.p1 ?? []).map(p => p.campaignId).join(',')}</span>
      <button onClick={reload}>reload</button>
    </div>
  )
}

beforeEach(() => vi.resetAllMocks())

describe('PromotionsProvider', () => {
  it('groups promotions by post and refetches on reload', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { promotions: [{ postId: 'p1', campaignId: 'c1' }, { postId: 'p1', campaignId: 'c2' }, { postId: 'p2', campaignId: 'c3' }] } })
    render(<PromotionsProvider><Probe /></PromotionsProvider>)
    await waitFor(() => expect(screen.getByTestId('p1').textContent).toBe('c1,c2'))
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social-posts/promotions')
    fireEvent.click(screen.getByText('reload'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
  })

  it('falls back to no promotions when the request fails', async () => {
    apiMock.mockResolvedValue({ ok: false, data: { error: 'nope' } })
    render(<PromotionsProvider><Probe /></PromotionsProvider>)
    await waitFor(() => expect(apiMock).toHaveBeenCalled())
    expect(screen.getByTestId('p1').textContent).toBe('')
  })
})
