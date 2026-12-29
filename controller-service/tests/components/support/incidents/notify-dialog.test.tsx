import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import NotifyDialog from '@controller/components/controller/support/incidents/NotifyDialog'
import { IID, incident } from './incident-fixtures'

const URL_ = `/api/admin/ecom/support/incidents/${IID}/notify`
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const TARGETS = [
  { conversationId: 'c1', name: 'Test Owner', channel: 'chat', via: 'text', refusal: null, reports: 2, told: true },
  { conversationId: 'w1', name: 'Lead Person', channel: 'whatsapp', via: 'text', refusal: null, reports: 1, told: false },
]
let preview: () => Response

beforeEach(() => {
  preview = () => json({ targets: TARGETS })
  fetchMock.mockReset().mockImplementation(async (_u: string, init?: RequestInit) => (init?.method === 'POST' ? json({ sent: 2, failed: 0, refused: 0, detail: null }) : preview()))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('NotifyDialog', () => {
  it('sends to those not told yet, and to everyone again when asked', async () => {
    const onSent = vi.fn()
    render(<NotifyDialog incident={incident({ status: 'fixed' })} open onClose={vi.fn()} onSent={onSent} />)
    const who = await screen.findByRole('list', { name: 'Who gets it' })
    expect(within(who).queryByText('Test Owner')).toBeNull()
    expect(within(who).getByText('Lead Person')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'Send again to the 1 person already told' }))
    expect(within(screen.getByRole('list', { name: 'Who gets it' })).getByText('Test Owner')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: ' Fixed now, thank you. ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to 2 people' }))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith({ sent: 2, failed: 0, refused: 0, detail: null }))
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(url).toBe(URL_)
    expect(JSON.parse(init.body)).toEqual({ body: 'Fixed now, thank you.', again: true })
  })

  it('sends nothing when nobody can be reached', async () => {
    preview = () => json({ error: 'Not allowed.' }, 403)
    render(<NotifyDialog incident={incident({ status: 'fixed' })} open onClose={vi.fn()} onSent={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Not allowed.')
    expect((screen.getByRole('button', { name: 'Send to 0 people' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
