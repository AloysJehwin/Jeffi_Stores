import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  when: (v: string | null) => v ?? '-',
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, action, children }: any) => <section><h3>{title}</h3>{action}{children}</section>,
}))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/admin/social/DirectMessages', () => ({ default: () => <div>dms</div> }))
vi.mock('@/components/admin/social/loading-parts', () => ({ CardsLoading: () => <div>loading-cards</div> }))

import Inbox from '@/components/admin/social/Inbox'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const item = { id: 'i1', network: 'facebook', kind: 'comment', author: 'Asha', text: 'Love it', rating: null, created_at: null, replied_at: null, reply_text: null, reply_by: null, post_caption: null, post_permalink: null }

beforeEach(() => {
  apiMock.mockImplementation(async (_url: string, opts?: any) => (opts?.method ? { ok: true, data: {} } : { ok: true, data: { items: [item] } }))
})

describe('Inbox', () => {
  it('lists comments and replies to one', async () => {
    render(
      <AdminScopesProvider role="" scopes={['social:write']}>
        <Inbox reloadKey={0} />
      </AdminScopesProvider>
    )
    expect(await screen.findByText('Asha')).toBeInTheDocument()
    expect(screen.getByText('dms')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/inbox?filter=open')
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    fireEvent.change(screen.getByPlaceholderText('Write a reply'), { target: { value: 'Thanks!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/inbox/i1', { method: 'POST', json: { text: 'Thanks!' } }))
  })

  it('has no reply button without write access', async () => {
    render(<Inbox reloadKey={0} />)
    expect(await screen.findByText('Asha')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument()
  })
})
