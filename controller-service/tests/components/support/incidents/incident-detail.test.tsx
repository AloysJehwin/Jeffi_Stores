import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import IncidentDetail from '@controller/components/controller/support/incidents/IncidentDetail'
import { MEDIA_MAX_BYTES } from '@controller/lib/owner-support/incidents/types'
import { detail, event, IID, incident, media, NOW, report } from './incident-fixtures'

const h = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))

const URL_ = `/api/admin/ecom/support/incidents/${IID}`
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const START = detail({
  reports: [report({ media: [media(), media({ kind: 'document', mime: 'application/pdf', name: 'bill.pdf', source: 'owner', conversationId: 'c1', messageId: null })] })],
  events: [event(), event({ id: 'e2', kind: 'owner_note', body: null, file: { name: 'clip.mp4', mime: 'video/mp4', size: 4096 }, actorName: 'Test Owner', byOwner: true })],
})
const TARGETS = [
  { conversationId: 'c1', name: 'Test Owner', channel: 'whatsapp', via: 'template', refusal: null, reports: 1, told: false },
  { conversationId: 'c2', name: 'Gone Owner', channel: null, via: null, refusal: 'opted_out', reports: 1, told: false },
]
let shown = START

beforeEach(() => {
  h.canWrite = true
  shown = START
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.endsWith('/members')) return json({ members: [{ id: 'u1', name: 'Asha Menon' }] })
    if (url === URL_ && method === 'GET') return json(shown)
    if (url === URL_ && method === 'PATCH') return json(detail({ incident: incident({ status: 'fixed' }) }))
    if (url === `${URL_}/events`) return json(detail({ events: [event(), event({ id: 'e3', kind: 'note', body: 'Logs say timeout' })] }), 201)
    if (url === `${URL_}/files`) return json(START, 201)
    if (url.startsWith(`${URL_}/reports?`)) return json(detail({ reports: [] }))
    if (url === `${URL_}/notify` && method === 'GET') return json({ targets: TARGETS })
    if (url === `${URL_}/notify`) return json({ sent: 1, failed: 0, refused: 1, detail: detail({ incident: incident({ status: 'fixed', untold: 0 }) }) })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sent = (part: string, method: string) => fetchMock.mock.calls.find(([u, i]) => String(u).includes(part) && (i?.method ?? 'GET') === method)
const open = () => render(<IncidentDetail id={IID} onBack={vi.fn()} onOpenConversation={vi.fn()} />)

describe('IncidentDetail', () => {
  it('shows the reports with what they sent, and the timeline', async () => {
    const { container } = open()
    expect(await screen.findByRole('heading', { name: '#7 Checkout fails' })).toBeTruthy()
    const sentFiles = screen.getByRole('list', { name: 'What they sent' })
    expect(within(sentFiles).getByRole('link', { name: 'Open screen.jpg' }).getAttribute('href')).toBe('/api/admin/ecom/support/team-whatsapp/conversations/w1/messages/tm1/media')
    expect(within(sentFiles).getByText('bill.pdf')).toBeTruthy()
    expect(within(sentFiles).getByText('Only its name was kept, not the file.')).toBeTruthy()
    expect(screen.getByText('Test Member opened the incident')).toBeTruthy()
    expect(screen.getByText('Test Owner added a file')).toBeTruthy()
    expect(container.querySelector('video')?.getAttribute('src')).toBe(`${URL_}/files?event=e2`)
  })

  it("says where each reporter's notice stands", async () => {
    const told = (state: 'sent' | 'sending' | 'failed') => ({ state, error: null, at: '2026-12-10T00:00:00Z' })
    shown = detail({ reports: [report({ id: 'r1', notify: told('sent') }), report({ id: 'r2', name: 'Second Owner', notify: told('sending') }), report({ id: 'r3', name: 'Third Owner', notify: told('failed') })] })
    open()
    expect(await screen.findByText('Told')).toBeTruthy()
    expect(screen.getByText('Sending')).toBeTruthy()
    expect(screen.getByText('Not delivered')).toBeTruthy()
  })

  it('puts state, severity and owner first on a phone, and says state and severity there only once', async () => {
    const { container } = open()
    await screen.findByRole('heading', { name: '#7 Checkout fails' })
    expect(container.querySelector('aside')?.className).toContain('max-md:order-first')
    const badges = container.querySelector('span.contents')!
    expect(badges.className).toContain('max-md:hidden')
    expect(badges.textContent).toBe('Looking into itMajor')
  })

  it('opens the conversation of a report', async () => {
    const onOpenConversation = vi.fn()
    render(<IncidentDetail id={IID} onBack={vi.fn()} onOpenConversation={onOpenConversation} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open the conversation with Test Owner' }))
    expect(onOpenConversation).toHaveBeenCalledWith('c1')
  })

  it('adds an internal note', async () => {
    open()
    const box = (await screen.findByLabelText('Internal note')) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: ' Logs say timeout ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByText('Logs say timeout')).toBeTruthy()
    expect(JSON.parse(sent('/events', 'POST')![1].body)).toEqual({ body: 'Logs say timeout' })
    expect(box.value).toBe('')
  })

  it('checks a file before uploading it', async () => {
    open()
    const input = await screen.findByLabelText('Attach a file')
    fireEvent.change(input, { target: { files: [new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' })] } })
    expect((await screen.findByRole('alert')).textContent).toContain('x.svg cannot be added.')
    const big = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: MEDIA_MAX_BYTES.image + 1 })
    fireEvent.change(input, { target: { files: [big] } })
    expect((await screen.findByRole('alert')).textContent).toContain('big.png is too large.')
    expect(sent('/files', 'POST')).toBeUndefined()
    fireEvent.change(input, { target: { files: [new File(['png'], 'shot.png', { type: 'image/png' })] } })
    await waitFor(() => expect(sent('/files', 'POST')).toBeTruthy())
    expect((sent('/files', 'POST')![1].body as FormData).get('file')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('takes a report off after a confirm', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the report of Test Owner' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('No reports yet. Add one from a conversation in the inbox.')).toBeTruthy()
    expect(String(sent('/reports?', 'DELETE')![0])).toBe(`${URL_}/reports?report=r1`)
  })

  it('changes the state', async () => {
    open()
    fireEvent.click(await screen.findByRole('combobox', { name: 'State' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Fixed' }))
    await waitFor(() => expect(sent(URL_, 'PATCH')).toBeTruthy())
    expect(JSON.parse(sent(URL_, 'PATCH')![1].body)).toEqual({ status: 'fixed' })
  })

  it('tells reporters once it is fixed, only on a click', async () => {
    shown = detail({ incident: incident({ status: 'fixed', untold: 2 }) })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Tell reporters' }))
    expect(screen.getByText('It is fixed. 2 reporters have not been told yet.')).toBeTruthy()
    const who = await screen.findByRole('list', { name: 'Who gets it' })
    expect(within(who).getByText('WhatsApp · template (24 hours over)')).toBeTruthy()
    expect(sent('/notify', 'POST')).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Send to 1 person' }))
    expect(await screen.findByText('It is fixed and every reporter has been told.')).toBeTruthy()
    expect(JSON.parse(sent('/notify', 'POST')![1].body)).toEqual({ body: 'Good news: the problem you told us about (#7 Checkout fails) is fixed. Thank you for reporting it. If you still see it, just reply here.', again: false })
  })

  it('closed after its fix, it still offers the notice while somebody waits, and only then', async () => {
    shown = detail({ incident: incident({ status: 'closed', fixedAt: NOW, closedAt: NOW, untold: 2 }) })
    const first = open()
    expect(await screen.findByText('It is fixed. 2 reporters have not been told yet.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tell reporters' })).toBeTruthy()
    first.unmount()
    shown = detail({ incident: incident({ status: 'closed', fixedAt: NOW, closedAt: NOW, untold: 0 }) })
    const second = open()
    await screen.findByRole('heading', { name: '#7 Checkout fails' })
    expect(screen.queryByRole('button', { name: 'Tell reporters' })).toBeNull()
    second.unmount()
    shown = detail({ incident: incident({ status: 'closed', closedAt: NOW, untold: 2 }) })
    open()
    await screen.findByRole('heading', { name: '#7 Checkout fails' })
    expect(screen.queryByRole('button', { name: 'Tell reporters' })).toBeNull()
  })

  it('lets read-only members look only', async () => {
    h.canWrite = false
    open()
    await screen.findByRole('heading', { name: '#7 Checkout fails' })
    expect(screen.queryByLabelText('Internal note')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit incident' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove the report of Test Owner' })).toBeNull()
    expect((screen.getByRole('combobox', { name: 'State' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
