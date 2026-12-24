import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { Wa, chat, json } from './fixtures'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/components/admin/support/SupportOpsPanel', () => ({ default: ({ sessionId }: { sessionId: string }) => <div>ops panel {sessionId}</div> }))
vi.mock('@/components/admin/whatsapp/app/info/WaQuoteDraftPanel', () => ({ default: () => <div>quote draft editor</div> }))

import WaInfoPane, { tomorrowTen, tomorrowTenIst } from '@/components/admin/whatsapp/app/info/WaInfoPane'
import LabelEditor from '@/components/admin/whatsapp/app/LabelEditor'
import { closeQuoteDraft, openQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'

const c = chat({ id: 's-1', labels: ['vip'], customer: { id: 'c-1', name: 'Asha Verma', email: null, phone: '+919800000001' }, aiEnabled: true })
const fetchMock = vi.fn()
const bodyOf = (method: string) => {
  const call = fetchMock.mock.calls.find(x => x[1]?.method === method)!
  return { url: call[0] as string, body: JSON.parse(call[1].body) }
}

beforeEach(() => {
  canWrite = true
  fetchMock.mockImplementation(() => json({ chat: c }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  closeQuoteDraft()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

const mount = (onChatChange = vi.fn()) => render(<Wa><WaInfoPane chat={c} onClose={vi.fn()} onChatChange={onChatChange} /></Wa>)

describe('WaInfoPane', () => {
  it('shows the contact, the customer link and the ops panel', () => {
    mount()
    expect(screen.getByText('Asha Verma')).toBeTruthy()
    expect(screen.getByText('+919800000001')).toBeTruthy()
    expect((screen.getByText(/Customer account/).closest('a') as HTMLAnchorElement).getAttribute('href')).toContain('/admin/customers/c-1')
    expect(screen.getByText('ops panel s-1')).toBeTruthy()
  })

  it('PATCHes the labels when one is added', async () => {
    const onChatChange = vi.fn()
    mount(onChatChange)
    const input = screen.getByLabelText('Add a label')
    fireEvent.change(input, { target: { value: 'wholesale' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(onChatChange).toHaveBeenCalled())
    const { url, body } = bodyOf('PATCH')
    expect(url).toBe('/api/admin/whatsapp/chats/s-1')
    expect(body).toEqual({ labels: ['vip', 'wholesale'] })
  })

  it('PUTs a reminder for the quick option and clears it', async () => {
    const { rerender } = render(<Wa><WaInfoPane chat={c} onClose={vi.fn()} onChatChange={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByText('In 1 hour'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Reminder set'))
    let { url, body } = bodyOf('PUT')
    expect(url).toBe('/api/admin/whatsapp/chats/s-1/reminder')
    expect(Date.parse(body.at)).toBeGreaterThan(Date.now())
    fetchMock.mockClear()
    const withReminder = { ...c, reminder: { at: new Date(Date.now() + 3_600_000).toISOString(), note: null, adminId: null } }
    rerender(<Wa><WaInfoPane chat={withReminder} onClose={vi.fn()} onChatChange={vi.fn()} /></Wa>)
    fireEvent.click(screen.getByText('Clear'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    ;({ url, body } = bodyOf('PUT'))
    expect(body).toEqual({ at: null })
  })

  it('PUTs a custom reminder with a note', async () => {
    mount()
    fireEvent.click(screen.getByText('Custom…'))
    fireEvent.click(screen.getByText('Reminder time'))
    fireEvent.click(screen.getByText('15', { selector: 'button' }))
    fireEvent.click(screen.getByText('Confirm'))
    fireEvent.change(screen.getByLabelText('Reminder note'), { target: { value: 'Call about the quote' } })
    fireEvent.click(screen.getByText('Set reminder'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(bodyOf('PUT').body).toMatchObject({ note: 'Call about the quote' })
  })

  it('switches the AI off for the chat', async () => {
    mount()
    fireEvent.click(screen.getByLabelText(/AI helps in this chat/))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(bodyOf('PATCH').body).toEqual({ aiEnabled: false })
  })

  it('shows the reply window', () => {
    render(<Wa><WaInfoPane chat={{ ...c, waWindowExpiresAt: new Date(Date.now() + 5 * 3600_000).toISOString() }} onClose={vi.fn()} onChatChange={vi.fn()} /></Wa>)
    expect(screen.getByText(/Reply window open until/)).toBeTruthy()
  })

  it('sets the AI timer with a PUT and reports the chat', async () => {
    const onChatChange = vi.fn()
    mount(onChatChange)
    fireEvent.click(screen.getByText('AI timer'))
    fireEvent.click(screen.getByRole('radio', { name: '30 min' }))
    fireEvent.click(screen.getByText('Set timer'))
    await waitFor(() => expect(fetchMock.mock.calls.filter(x => String(x[0]).includes('/ai-timer'))).toHaveLength(1))
    expect(bodyOf('PUT').body).toEqual({ minutes: 30, until: null })
    await waitFor(() => expect(onChatChange).toHaveBeenCalled())
  })

  it('shows the countdown chip while an AI answer is pending and cancels it', async () => {
    render(<Wa><WaInfoPane chat={{ ...c, aiTimer: { minutes: 10, until: null, dueAt: new Date(Date.now() + 125_000).toISOString() } } as typeof c} onClose={vi.fn()} onChatChange={vi.fn()} /></Wa>)
    expect(screen.getByTestId('timer-chip').textContent).toMatch(/AI replies in 2:0\d/)
    fireEvent.click(screen.getByLabelText('Cancel the AI timer'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(bodyOf('PUT').body).toEqual({ minutes: null })
  })

  it('is read-only without write access', () => {
    canWrite = false
    mount()
    expect(screen.queryByLabelText('Add a label')).toBeNull()
    expect(screen.queryByText('In 1 hour')).toBeNull()
    expect((screen.getByLabelText(/AI helps in this chat/) as HTMLInputElement).disabled).toBe(true)
  })

  it('shows the quote draft editor on top when the thread opened one for this chat', () => {
    mount()
    expect(screen.queryByText('quote draft editor')).toBeNull()
    act(() => openQuoteDraft('s-1', ['m-1']))
    expect(screen.getByText('quote draft editor')).toBeTruthy()
  })
})

describe('tomorrowTenIst', () => {
  it('is 10:00 India time on the next India day', () => {
    expect(tomorrowTenIst(new Date('2026-03-10T20:00:00Z'))).toBe('2026-03-12T04:30:00.000Z')
    expect(tomorrowTenIst(new Date('2026-03-10T05:00:00Z'))).toBe('2026-03-11T04:30:00.000Z')
  })
  it('is 10:00 on the store clock abroad, the night the clocks change too', () => {
    expect(tomorrowTen(new Date('2026-03-10T20:00:00Z'), 'Europe/Berlin')).toBe('2026-03-11T09:00:00.000Z')
    expect(tomorrowTen(new Date('2026-03-28T12:00:00Z'), 'Europe/Berlin')).toBe('2026-03-29T08:00:00.000Z')
    expect(tomorrowTen(new Date('2026-10-24T12:00:00Z'), 'Europe/Berlin')).toBe('2026-10-25T09:00:00.000Z')
  })
})

describe('LabelEditor', () => {
  it('lists suggestions and removes a label', async () => {
    const onChange = vi.fn()
    render(<LabelEditor labels={['vip']} suggestions={['vip', 'cod']} onChange={onChange} />)
    fireEvent.click(screen.getByText('cod'))
    expect(onChange).toHaveBeenCalledWith(['vip', 'cod'])
    fireEvent.click(screen.getByLabelText('Remove label vip'))
    expect(onChange).toHaveBeenCalledWith([])
  })
})
