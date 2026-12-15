import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({ api: (...a: any[]) => apiMock(...a) }))

import PromoteDialog from '@/components/admin/social/PromoteDialog'

const post: any = { id: 'p1', platform: 'ig', caption: 'New drop', title: null, link_url: 'https://s.in/p' }
const boot = (o: any = {}) => ({
  ok: true,
  data: { eligible: true, reason: null, currency: 'INR', adAccountId: 'act_1', defaultLocation: { key: 'IN', name: 'India', type: 'country' }, writeMode: 'live', ...o },
})

beforeEach(() => {
  vi.resetAllMocks()
})

describe('PromoteDialog', () => {
  it('shows the budget times days and that the campaign starts paused', async () => {
    apiMock.mockResolvedValueOnce(boot())
    render(<PromoteDialog post={post} onClose={vi.fn()} onDone={vi.fn()} />)
    const total = await screen.findByTestId('promote-total')
    expect(total.textContent).toContain('INR 100 a day for 7 days')
    expect(total.textContent).toContain('INR 700')
    expect(total.textContent).toContain('starts paused')
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social-posts/p1/promote')
  })

  it('shows Meta eligibility errors and blocks the buttons', async () => {
    apiMock.mockResolvedValueOnce(boot({ eligible: false, reason: 'Meta says no' }))
    render(<PromoteDialog post={post} onClose={vi.fn()} onDone={vi.fn()} />)
    expect(await screen.findByText('Meta says no')).toBeTruthy()
    expect((screen.getByText('Preview') as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a load error', async () => {
    apiMock.mockResolvedValueOnce({ ok: false, data: { error: 'Post not found.' } })
    render(<PromoteDialog post={post} onClose={vi.fn()} onDone={vi.fn()} />)
    expect(await screen.findByText('Post not found.')).toBeTruthy()
  })

  it('previews first, then creates and reports done', async () => {
    apiMock.mockResolvedValueOnce(boot()).mockResolvedValue({ ok: true, data: { ok: true, preview: true } })
    const onDone = vi.fn()
    const onClose = vi.fn()
    render(<PromoteDialog post={post} onClose={onClose} onDone={onDone} />)
    await screen.findByTestId('promote-total')
    expect((screen.getByText('Create paused campaign') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Preview'))
    await screen.findByText('Meta accepted this campaign.')
    const [, previewCall] = apiMock.mock.calls[1]
    expect(previewCall.json.preview).toBe(true)
    expect(previewCall.json.spec).toMatchObject({ objective: 'OUTCOME_ENGAGEMENT', budget: { type: 'daily', amount: 100 }, creative: { kind: 'post' } })
    fireEvent.click(screen.getByText('Create paused campaign'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(apiMock.mock.calls[2][1].json.preview).toBe(false)
    expect(showToast).toHaveBeenCalledWith('Campaign created (paused). Start it from Meta Ads.', 'success')
    expect(onClose).toHaveBeenCalled()
  })

  it('lists the problems Meta or the checks return', async () => {
    apiMock.mockResolvedValueOnce(boot()).mockResolvedValue({ ok: false, data: { problems: ['Use a daily budget of at least 100.'] } })
    render(<PromoteDialog post={post} onClose={vi.fn()} onDone={vi.fn()} />)
    await screen.findByTestId('promote-total')
    fireEvent.click(screen.getByText('Preview'))
    expect(await screen.findByText('Use a daily budget of at least 100.')).toBeTruthy()
  })

  it('needs a link for traffic', async () => {
    apiMock.mockResolvedValueOnce(boot())
    render(<PromoteDialog post={{ ...post, link_url: null }} onClose={vi.fn()} onDone={vi.fn()} />)
    await screen.findByTestId('promote-total')
    fireEvent.click(screen.getByText('Traffic'))
    expect((screen.getByText('Preview') as HTMLButtonElement).disabled).toBe(true)
  })
})
