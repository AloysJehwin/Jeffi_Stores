import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, RequireAi: ({ children }: any) => <>{children}</> }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  when: (v: string | null) => v ?? '',
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, children }: any) => <section><h3>{title}</h3>{children}</section>,
}))
vi.mock('@/components/admin/social/loading-parts', () => ({ CardsLoading: () => <div>loading</div> }))

import DirectMessages from '@/components/admin/social/DirectMessages'

const summary = (windowOpen: boolean) => ({ id: 't_1', withName: 'buyer', updatedAt: '2026-12-01', lastText: 'Is it in stock?', windowOpen, windowClosesAt: null })
const full = (windowOpen: boolean) => ({
  ...summary(windowOpen),
  messages: [
    { id: 'm1', text: 'Is it in stock?', fromName: 'buyer', mine: false, createdAt: '2026-12-01', hasAttachment: false },
    { id: 'm2', text: 'Yes!', fromName: 'shop', mine: true, createdAt: '2026-12-01', hasAttachment: false },
  ],
})
const ready = (windowOpen = true) => ({ ok: true, data: { state: 'ready', threads: [summary(windowOpen)] } })

beforeEach(() => {
  vi.clearAllMocks()
  canWrite = true
})

describe('DirectMessages', () => {
  it('asks to connect Instagram when there is no account', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { state: 'not_connected', threads: [] } })
    render(<DirectMessages reloadKey={0} />)
    expect(await screen.findByText(/Connect Instagram in Accounts/)).toBeTruthy()
  })

  it('asks to reconnect Facebook instead of failing', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { state: 'reconnect', threads: [] } })
    render(<DirectMessages reloadKey={0} />)
    expect(await screen.findByText('Reconnect Facebook in Accounts to allow Instagram messages')).toBeTruthy()
  })

  it('shows a load error', async () => {
    apiMock.mockResolvedValue({ ok: false, data: { error: 'Meta is down' } })
    render(<DirectMessages reloadKey={0} />)
    expect(await screen.findByText('Meta is down')).toBeTruthy()
  })

  it('opens a thread and sends a reply inside the window', async () => {
    apiMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return { ok: true, data: { ok: true } }
      if (url.includes('?thread=')) return { ok: true, data: { thread: full(true) } }
      return ready()
    })
    render(<DirectMessages reloadKey={0} />)
    fireEvent.click(await screen.findByText('buyer'))
    expect(await screen.findByText('Yes!')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Write a message'), { target: { value: ' Thanks ' } })
    fireEvent.click(screen.getByText('Send message'))
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith('/api/admin/social/messages', { method: 'POST', json: { threadId: 't_1', text: 'Thanks' } })
    )
    expect(showToast).toHaveBeenCalledWith('Message sent', 'success')
  })

  it('shows the window note instead of a reply box when the window is closed', async () => {
    apiMock.mockImplementation(async (url: string) => (url.includes('?thread=') ? { ok: true, data: { thread: full(false) } } : ready(false)))
    render(<DirectMessages reloadKey={0} />)
    expect(await screen.findByText('Reply window closed')).toBeTruthy()
    fireEvent.click(screen.getByText('buyer'))
    expect(await screen.findByText(/24-hour messaging window/)).toBeTruthy()
    expect(screen.queryByPlaceholderText('Write a message')).toBeNull()
  })

  it('hides the reply box without write access', async () => {
    canWrite = false
    apiMock.mockImplementation(async (url: string) => (url.includes('?thread=') ? { ok: true, data: { thread: full(true) } } : ready()))
    render(<DirectMessages reloadKey={0} />)
    fireEvent.click(await screen.findByText('buyer'))
    await screen.findByText('Yes!')
    expect(screen.queryByPlaceholderText('Write a message')).toBeNull()
  })
})
