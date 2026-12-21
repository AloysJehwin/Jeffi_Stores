import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, waitFor, screen, fireEvent } from '@testing-library/react'
import OwnerConversation from '@controller/components/controller/support/OwnerConversation'
import type { OwnerConversation as Conv, OwnerMessage } from '@controller/lib/owner-support/types'

const now = new Date().toISOString()
const conv = (o: Partial<Conv> = {}): Conv => ({
  id: 'c1', ownerId: 'o1', ownerName: 'Asha Rao', ownerEmail: 'asha@example.com', tenantId: 't1', tenantName: 'Asha Sarees', tenantSlug: 'asha',
  channel: 'whatsapp', subject: null, contactName: null, contactPhone: '+919900000001', contactEmail: null, status: 'open',
  assigneeId: null, assigneeName: null, waWindowOpen: true, unread: 0, lastMessageAt: now, lastMessage: null, createdAt: now, ...o,
})
const msg = (o: Partial<OwnerMessage>): OwnerMessage => ({
  id: 'm1', conversationId: 'c1', sender: 'owner', kind: 'message', channel: 'whatsapp', body: 'Hello', authorId: null, authorName: null,
  status: 'received', error: null, aiDrafted: false, attachments: [], createdAt: now, ...o,
})

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
let c: Conv
let messages: OwnerMessage[]
let hasMore: boolean
let onChange: ReturnType<typeof vi.fn<(...a: any[]) => any>>

const callsTo = (re: RegExp, method?: string) => fetchMock.mock.calls.filter(([u, i]) => re.test(String(u)) && (!method || i?.method === method))

beforeEach(() => {
  c = conv()
  messages = [
    msg({ id: 'm1', body: 'My store is down' }),
    msg({ id: 'm2', sender: 'admin', kind: 'note', status: 'internal', body: 'Checking the pods', authorId: 'a1', authorName: 'Me' }),
    msg({ id: 'm3', sender: 'admin', body: 'On it', authorId: 'a1', authorName: 'Me', status: 'failed', error: 'Template rejected', aiDrafted: true, attachments: [{ name: 'log.txt', mime: null, size: null }] }),
    msg({ id: 'm4', sender: 'system', body: 'Status changed to open' }),
  ]
  hasMore = false
  onChange = vi.fn<(...a: any[]) => any>()
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    const m = init?.method ?? 'GET'
    if (/\/messages\/m3\/retry$/.test(url)) return json({ message: msg({ id: 'm3', sender: 'admin', body: 'On it', status: 'sent', authorId: 'a1' }), conversation: c })
    if (/\/messages$/.test(url) && m === 'POST') {
      const b = JSON.parse(String(init?.body))
      return json({ message: msg({ id: 'srv1', sender: 'admin', kind: b.kind, body: b.body, status: b.kind === 'note' ? 'internal' : 'sent', aiDrafted: !!b.aiDrafted, authorId: 'a1' }), conversation: c }, 201)
    }
    if (/\/draft$/.test(url)) return json({ text: 'Drafted reply' })
    if (/\/canned$/.test(url)) return json({ replies: [{ id: 'k1', title: 'Restart steps', body: 'Please restart the store.', updatedAt: now }, { id: 'k2', title: 'Billing', body: 'Billing info.', updatedAt: now }] })
    if (/\/conversations\/c1$/.test(url) && m === 'PATCH') {
      c = { ...c, ...JSON.parse(String(init?.body)) }
      return json({ conversation: c })
    }
    if (/\/messages\?limit=50&before=m1$/.test(url)) return json({ messages: [msg({ id: 'm0', body: 'An older one' })], hasMore: false, nextCursor: null })
    if (/\/conversations\/c1\?limit=50$/.test(url)) return json({ conversation: c, messages, hasMore, nextCursor: hasMore ? 'm1' : null })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = async (extra: Partial<Conv> = {}) => {
  c = { ...c, ...extra }
  render(<OwnerConversation conversationId="c1" me="a1" meName="Me" onChange={onChange} onClose={() => {}} />)
  await screen.findByText('My store is down')
}
const box = () => screen.getByLabelText('Reply') as HTMLTextAreaElement

describe('OwnerConversation', () => {
  it('renders messages, notes, system lines, attachments and the AI badge', async () => {
    await open()
    expect(screen.getByText('Internal note', { selector: 'p' })).toBeTruthy()
    expect(screen.getByText('Checking the pods')).toBeTruthy()
    expect(screen.getByText('Status changed to open')).toBeTruthy()
    expect(screen.getByText('log.txt')).toBeTruthy()
    expect(screen.getByText('AI draft', { selector: 'span' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Store info' })).toBeTruthy()
    expect(screen.getByText('Replies go out by WhatsApp')).toBeTruthy()
  })

  it('opens on the newest page and loads the one above it, oldest first', async () => {
    hasMore = true
    await open()
    expect(callsTo(/\/conversations\/c1\?limit=50$/)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    expect(await screen.findByText('An older one')).toBeTruthy()
    const shown = [...document.querySelectorAll('[data-history-key]')].map(e => e.getAttribute('data-history-key'))
    expect(shown).toEqual(['m0', 'm1', 'm2', 'm3', 'm4'])
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).toBeNull()
  })

  it('warns outside the WhatsApp window', async () => {
    await open({ waWindowOpen: false })
    expect(screen.getByText(/approved support template/)).toBeTruthy()
  })

  it('shows Couldn\'t send with the error and retries via the retry URL', async () => {
    await open()
    expect(screen.getByText("Couldn't send")).toBeTruthy()
    expect(screen.getByText('Template rejected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(callsTo(/\/messages\/m3\/retry$/, 'POST')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText("Couldn't send")).toBeNull())
    expect(screen.getByText('Sent')).toBeTruthy()
    expect(onChange).toHaveBeenCalled()
  })

  it('sends a reply and an internal note with the right bodies', async () => {
    await open()
    fireEvent.change(box(), { target: { value: 'We are on it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(callsTo(/\/messages$/, 'POST')).toHaveLength(1))
    expect(JSON.parse(callsTo(/\/messages$/, 'POST')[0][1].body)).toEqual({ body: 'We are on it', kind: 'message' })
    await waitFor(() => expect(box().value).toBe(''))
    fireEvent.click(screen.getByRole('button', { name: 'Internal note' }))
    fireEvent.change(screen.getByLabelText('Internal note'), { target: { value: 'Escalate' } })
    fireEvent.keyDown(screen.getByLabelText('Internal note'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(callsTo(/\/messages$/, 'POST')).toHaveLength(2))
    expect(JSON.parse(callsTo(/\/messages$/, 'POST')[1][1].body)).toEqual({ body: 'Escalate', kind: 'note' })
  })

  it('shows the HTTP error inline and keeps the text', async () => {
    await open()
    fetchMock.mockImplementationOnce(async () => json({ error: 'Too long' }, 400))
    fireEvent.change(box(), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Too long')).toBeTruthy()
    expect(box().value).toBe('x')
  })

  it('AI draft fills the textarea and the send carries aiDrafted', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: /AI draft/ }))
    await waitFor(() => expect(box().value).toBe('Drafted reply'))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(callsTo(/\/messages$/, 'POST')).toHaveLength(1))
    expect(JSON.parse(callsTo(/\/messages$/, 'POST')[0][1].body)).toEqual({ body: 'Drafted reply', kind: 'message', aiDrafted: true })
  })

  it('shows a 503 from the draft inline', async () => {
    await open()
    fetchMock.mockImplementationOnce(async () => json({ error: 'AI gateway unavailable' }, 503))
    fireEvent.click(screen.getByRole('button', { name: /AI draft/ }))
    expect(await screen.findByText('AI gateway unavailable')).toBeTruthy()
  })

  it('inserts a canned reply from the inline dropdown', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Canned replies' }))
    fireEvent.change(await screen.findByLabelText('Filter canned replies'), { target: { value: 'bill' } })
    expect(screen.queryByText('Restart steps')).toBeNull()
    fireEvent.click(screen.getByText('Billing'))
    expect(box().value).toBe('Billing info.')
  })

  it('PATCHes status and assignee', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Resolved' }))
    await waitFor(() => expect(callsTo(/\/conversations\/c1$/, 'PATCH')).toHaveLength(1))
    expect(JSON.parse(callsTo(/\/conversations\/c1$/, 'PATCH')[0][1].body)).toEqual({ status: 'resolved' })
    fireEvent.click(screen.getByRole('button', { name: /Assignee/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Assign to me' }))
    await waitFor(() => expect(callsTo(/\/conversations\/c1$/, 'PATCH')).toHaveLength(2))
    expect(JSON.parse(callsTo(/\/conversations\/c1$/, 'PATCH')[1][1].body)).toEqual({ assigneeId: 'a1' })
    fireEvent.click(screen.getByRole('button', { name: /Assignee/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unassigned' }))
    await waitFor(() => expect(callsTo(/\/conversations\/c1$/, 'PATCH')).toHaveLength(3))
    expect(JSON.parse(callsTo(/\/conversations\/c1$/, 'PATCH')[2][1].body)).toEqual({ assigneeId: null })
  })

  it('links an unlinked conversation to a store', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (/\/tenants\?/.test(url)) return json({ tenants: [{ id: 't9', slug: 'nine', name: 'Nine Store', status: 'live', ownerEmail: 'n@example.com' }] })
      if (/\/conversations\/c1$/.test(url) && init?.method === 'PATCH') return json({ conversation: conv({ tenantId: 't9', tenantName: 'Nine Store' }) })
      return json({ conversation: conv({ tenantId: null, tenantName: null }), messages })
    })
    render(<OwnerConversation conversationId="c1" me="a1" meName="Me" onChange={onChange} onClose={() => {}} />)
    fireEvent.focus(await screen.findByLabelText('Search stores'))
    fireEvent.click(await screen.findByText('Nine Store'))
    await waitFor(() => expect(callsTo(/\/conversations\/c1$/, 'PATCH')).toHaveLength(1))
    expect(JSON.parse(callsTo(/\/conversations\/c1$/, 'PATCH')[0][1].body)).toEqual({ tenantId: 't9' })
    expect(await screen.findByText(/Nine Store/)).toBeTruthy()
    expect(screen.queryByLabelText('Search stores')).toBeNull()
  })
})
