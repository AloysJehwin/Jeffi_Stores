import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, children }: any) => <section><h3>{title}</h3>{children}</section>,
}))
vi.mock('@/components/admin/social/PostGroup', () => ({ default: () => <div>post-group</div> }))
vi.mock('@/components/admin/social/loading-parts', () => ({ CardsLoading: () => <div>loading-cards</div> }))

import Approvals from '@/components/admin/social/Approvals'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const post: any = { id: 'p1', group_id: null, platform: 'fb', approval_status: 'pending', status: 'draft' }
const ui = (posts: any, onChange = vi.fn()) => (
  <AdminScopesProvider role="" scopes={['social:write', 'social:approve']}>
    <Approvals posts={posts} canApprove onChange={onChange} />
  </AdminScopesProvider>
)

beforeEach(() => {
  apiMock.mockResolvedValue({ ok: true, data: {} })
})

describe('Approvals', () => {
  it('shows a skeleton while loading and a note when nothing waits', () => {
    const { rerender } = render(ui(null))
    expect(screen.getByText('loading-cards')).toBeInTheDocument()
    rerender(ui([]))
    expect(screen.getByText('Nothing is waiting for approval.')).toBeInTheDocument()
  })

  it('approves a waiting post', async () => {
    const onChange = vi.fn()
    render(ui([post], onChange))
    expect(screen.getByText('Waiting for approval (1)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social-posts/p1/approve', { method: 'POST', json: { approve: true } })
  })
})
