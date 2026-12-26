import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let canWrite = true
let canAds = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: (s: string) => (s === 'meta_ads_campaigns' ? canAds : canWrite) }))
let promos: Record<string, any[]> = {}
const reloadPromotions = vi.fn()
vi.mock('@/components/admin/social/promotions-context', () => ({ usePromotions: () => ({ byPost: promos, reload: reloadPromotions }) }))
vi.mock('@/components/admin/social/PromoteDialog', () => ({
  default: ({ post, onClose, onDone }: any) => (
    <div role="dialog">
      promote-{post.id}
      <button onClick={onDone}>done</button>
      <button onClick={onClose}>close-dialog</button>
    </div>
  ),
}))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  when: (v: string | null) => v ?? '-',
  Badge: ({ children }: any) => <span>{children}</span>,
}))
vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button onClick={onClick}>{label}</button> }))
vi.mock('@/components/ui/DateTimePicker', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/ImageUrlInput', () => ({ default: () => <div /> }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/admin/media/VideoUrlInput', () => ({ default: () => <div /> }))

import PostGroup from '@/components/admin/social/PostGroup'

const post = (o: any = {}) => ({
  id: 'p1', group_id: null, platform: 'ig', caption: 'Hi', hashtags: null, title: null, link_url: null, image_url: null, image_urls: null,
  video_url: null, scheduled_at: '2026-12-01T10:00:00Z', status: 'posted', approval_status: 'none', attempts: 1, last_error: null,
  next_attempt_at: null, posted_id: 'm1', permalink: null, source: 'manual', ...o,
})

beforeEach(() => {
  vi.resetAllMocks()
  canWrite = true
  canAds = true
  promos = {}
})

describe('PostGroup delete from Instagram', () => {
  it('only offers it on a posted Instagram post with a media id, for writers', () => {
    const { rerender } = render(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.getByText('Delete from Instagram')).toBeTruthy()
    rerender(<PostGroup posts={[post({ platform: 'fb' })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Delete from Instagram')).toBeNull()
    rerender(<PostGroup posts={[post({ posted_id: null })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Delete from Instagram')).toBeNull()
    rerender(<PostGroup posts={[post({ status: 'pending' })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Delete from Instagram')).toBeNull()
    canWrite = false
    rerender(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.queryByText('Delete from Instagram')).toBeNull()
  })

  it('asks first, and keeping the post sends nothing', () => {
    render(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    fireEvent.click(screen.getByText('Delete from Instagram'))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    fireEvent.click(screen.getByText('Keep post'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('deletes after confirming and refreshes', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { ok: true } })
    const onChange = vi.fn()
    render(<PostGroup posts={[post()]} onChange={onChange} />)
    fireEvent.click(screen.getByText('Delete from Instagram'))
    fireEvent.click(screen.getAllByText('Delete from Instagram').pop()!)
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social-posts/p1/instagram', { method: 'DELETE' })
    expect(showToast).toHaveBeenCalledWith('Deleted from Instagram', 'success')
  })

  it('shows the reconnect message when the permission is missing', async () => {
    apiMock.mockResolvedValue({ ok: false, data: { error: 'x', code: 'reconnect' } })
    const onChange = vi.fn()
    render(<PostGroup posts={[post()]} onChange={onChange} />)
    fireEvent.click(screen.getByText('Delete from Instagram'))
    fireEvent.click(screen.getAllByText('Delete from Instagram').pop()!)
    expect(await screen.findByText('Reconnect Facebook in Accounts to allow deleting Instagram posts')).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('notes a removed post', () => {
    render(<PostGroup posts={[post({ status: 'cancelled', last_error: 'Deleted from Instagram' })]} onChange={vi.fn()} />)
    expect(screen.getByText('Deleted from Instagram')).toBeTruthy()
  })
})

describe('PostGroup, what the message says', () => {
  const press = async (label: string, before: any, after: any) => {
    apiMock.mockResolvedValue({ ok: true, data: { ok: true, post: after && post(after) } })
    const { unmount } = render(<PostGroup posts={[post(before)]} onChange={vi.fn()} />)
    fireEvent.click(screen.getByText(label))
    if (label === 'Edit') fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(showToast).toHaveBeenCalled())
    unmount()
    const said = showToast.mock.lastCall
    showToast.mockClear()
    return said
  }
  const AHEAD = '2099-01-01T10:00:00Z'

  it('says that a changed post waits for approval, else that it is saved', async () => {
    const before = { status: 'pending', approval_status: 'approved' }
    expect(await press('Edit', before, { ...before, approval_status: 'pending' })).toEqual(['Saved. It waits for approval before it publishes.', 'success'])
    expect(await press('Edit', before, before)).toEqual(['Saved', 'success'])
  })

  it('says whether a post that is put back waits for approval, for its time or goes out now', async () => {
    const before = { status: 'cancelled', approval_status: 'rejected' }
    expect(await press('Retry', before, { status: 'pending', approval_status: 'pending', scheduled_at: AHEAD })).toEqual(['It waits for approval before it publishes.', 'success'])
    expect(await press('Retry', before, { status: 'pending', approval_status: 'approved', scheduled_at: AHEAD })).toEqual([`Queued again for ${AHEAD}`, 'success'])
    expect(await press('Retry', before, { status: 'pending', approval_status: 'none', scheduled_at: '2026-01-01T10:00:00Z' })).toEqual(['Queued again', 'success'])
  })

  it('says that a scheduled draft still waits for approval', async () => {
    const draft = { status: 'draft', approval_status: 'pending' }
    expect(await press('Schedule', draft, { ...draft, status: 'pending' })).toEqual(['It waits for approval before it publishes.', 'success'])
    expect(await press('Schedule', { status: 'draft' }, { status: 'pending' })).toEqual(['Scheduled', 'success'])
  })
})

describe('PostGroup promote', () => {
  it('offers Promote on published Facebook and Instagram posts for writers with Meta Ads access', () => {
    const { rerender } = render(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.getByText('Promote')).toBeTruthy()
    rerender(<PostGroup posts={[post({ platform: 'fb', posted_id: '1_2' })]} onChange={vi.fn()} />)
    expect(screen.getByText('Promote')).toBeTruthy()
    rerender(<PostGroup posts={[post({ platform: 'youtube' })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Promote')).toBeNull()
    rerender(<PostGroup posts={[post({ status: 'pending' })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Promote')).toBeNull()
    rerender(<PostGroup posts={[post({ posted_id: null })]} onChange={vi.fn()} />)
    expect(screen.queryByText('Promote')).toBeNull()
    canAds = false
    rerender(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.queryByText('Promote')).toBeNull()
    canAds = true
    canWrite = false
    rerender(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.queryByText('Promote')).toBeNull()
  })

  it('opens the dialog and refreshes promotions and posts when it finishes', () => {
    const onChange = vi.fn()
    render(<PostGroup posts={[post()]} onChange={onChange} />)
    fireEvent.click(screen.getByText('Promote'))
    expect(screen.getByRole('dialog').textContent).toContain('promote-p1')
    fireEvent.click(screen.getByText('done'))
    expect(reloadPromotions).toHaveBeenCalled()
    expect(onChange).toHaveBeenCalled()
    fireEvent.click(screen.getByText('close-dialog'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a Promoted badge with spend, results and a link to the campaign', () => {
    promos = { p1: [{ id: 'r1', postId: 'p1', campaignId: 'c1', spend: 1250, results: 42, resultType: 'engagements' }] }
    render(<PostGroup posts={[post()]} onChange={vi.fn()} />)
    expect(screen.getByText('Promoted')).toBeTruthy()
    expect(screen.getByText(/Spend ₹1,250, 42 engagements/)).toBeTruthy()
    expect(screen.getByText('View campaign').getAttribute('href')).toMatch(/meta-ads$/)
  })
})
