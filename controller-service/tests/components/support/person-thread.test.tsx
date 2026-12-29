import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import PersonThread from '@controller/components/controller/support/PersonThread'
import type { PersonDetail, PersonMessage } from '@controller/lib/owner-support/inbox-types'
import { channelState, fromOwner, fromTeam, leadPerson, ownerMsg, personDetail, teamConv, teamMsg } from './support-fixtures'

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const callsTo = (re: RegExp, method?: string) => fetchMock.mock.calls.filter(([u, i]) => re.test(String(u)) && (!method || i?.method === method))
const bodies = (re: RegExp, method: string) => callsTo(re, method).map(([, i]) => JSON.parse(String(i.body)))

let person: PersonDetail
let timeline: Record<string, PersonMessage[]>
let personStatus: number
let retryOk: boolean
const onChange = vi.fn()
const onClose = vi.fn()

const failed = ownerMsg({ id: 'm3', sender: 'admin', body: 'On it', authorId: 'u1', authorName: 'Test Agent', status: 'failed', error: 'Template rejected' })

beforeEach(() => {
  person = personDetail()
  timeline = { all: [fromOwner(ownerMsg({ body: 'My store is slow' }))] }
  personStatus = 200
  retryOk = false
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url === '/api/admin/ecom/support/conversations/c1/messages/m3/retry') {
      if (!retryOk) return json({ error: 'Provider down' }, 502)
      const sent = { ...failed, status: 'sent' as const, error: null }
      timeline.all = timeline.all.map(x => (x.id === 'm3' ? fromOwner(sent) : x))
      return json({ message: sent })
    }
    const page = /\/people\/[^/]+\/messages\?(.*)$/.exec(url)
    if (page) return json({ messages: timeline[new URLSearchParams(page[1]).get('channel') ?? 'all'] ?? [], hasMore: false, nextCursor: null })
    if (/\/people\/[^/]+\/messages$/.test(url) && method === 'POST') {
      const b = JSON.parse(String(init?.body))
      return json({ message: fromOwner(ownerMsg({ id: 'srv1', sender: 'admin', kind: b.kind, channel: b.channel, body: b.body, authorId: 'u1', status: 'sent' })), person }, 201)
    }
    if (/\/people\/[^/]+$/.test(url)) {
      if (method !== 'PATCH') return personStatus === 200 ? json({ person }) : json({ error: 'Not found' }, personStatus)
      const b = JSON.parse(String(init?.body))
      if (b.read) person = { ...person, unread: 0 }
      if (b.status) person = { ...person, status: b.status }
      if ('assigneeId' in b) person = { ...person, assigneeId: b.assigneeId, assigneeName: b.assigneeId === 'u2' ? 'Other Agent' : b.assigneeId ? 'Test Agent' : null }
      if ('assigneeRole' in b) person = { ...person, assigneeRole: b.assigneeRole }
      if ('takeover' in b && person.team) person = { ...person, team: { ...person.team, takenOverAt: b.takeover ? new Date().toISOString() : null, takenOverBy: b.takeover ? 'u1' : null, takenOverByName: b.takeover ? 'Test Agent' : null } }
      return json({ person })
    }
    if (url.endsWith('/team-whatsapp/members')) return json({ members: [{ id: 'u1', name: 'Test Agent', role: 'support' }, { id: 'u2', name: 'Other Agent', role: 'support' }] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (id = 'c1') => render(<PersonThread id={id} me="u1" meName="Test Agent" onChange={onChange} onClose={onClose} />)

describe('PersonThread', () => {
  it('loads the person and their timeline, marks them read and shows where each message came from', async () => {
    person = personDetail({ unread: 2 })
    timeline.all.push(fromOwner(ownerMsg({ id: 'm2', sender: 'admin', kind: 'note', status: 'internal', body: 'Checking the logs', authorId: 'u1', authorName: 'Test Agent' })))
    show()
    expect(await screen.findByText('My store is slow')).toBeTruthy()
    expect(screen.getByText('Checking the logs')).toBeTruthy()
    // The note went nowhere: no channel on it.
    expect(screen.getAllByRole('img', { name: 'Help chat' })).toHaveLength(1)
    expect(callsTo(/\/people\/c1\/messages\?limit=50$/)).toHaveLength(1)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', unread: 2 }))
    await waitFor(() => expect(bodies(/\/people\/c1$/, 'PATCH')).toEqual([{ read: true }]))
    expect(screen.getByRole('button', { name: 'Show store info' })).toBeTruthy()
    // One channel: no switch.
    expect(screen.queryByRole('group', { name: 'Filter by channel' })).toBeNull()
  })

  it('shows a message sent from elsewhere on the page at once', async () => {
    const at = (sent: number) => <PersonThread id="c1" sent={sent} me="u1" meName="Test Agent" onChange={onChange} onClose={onClose} />
    const { rerender } = render(at(0))
    await screen.findByText('My store is slow')
    timeline.all.push(fromOwner(ownerMsg({ id: 'm9', sender: 'admin', channel: 'email', body: 'Your zone is live', authorId: 'u1', status: 'sent' })))
    rerender(at(0))
    expect(callsTo(/\/people\/c1\/messages\?/)).toHaveLength(1)
    rerender(at(1))
    expect(await screen.findByText('Your zone is live')).toBeTruthy()
  })

  it('retries a failed reply and says why a retry failed', async () => {
    timeline.all.push(fromOwner(failed))
    show()
    expect(await screen.findByText("Couldn't send")).toBeTruthy()
    expect(screen.getByText('Template rejected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Retry failed: Provider down')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain("Couldn't send")
    retryOk = true
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByText('Sending...')).toBeTruthy()
    expect(await screen.findByText('Sent')).toBeTruthy()
    expect(screen.queryByText("Couldn't send")).toBeNull()
    expect(screen.queryByText('Retry failed: Provider down')).toBeNull()
    expect(callsTo(/\/messages\/m3\/retry$/, 'POST')).toHaveLength(2)
    // A good retry reloads the timeline.
    await waitFor(() => expect(callsTo(/\/people\/c1\/messages\?/)).toHaveLength(2))
  })

  it('switches channel: the timeline reloads for it and the reply goes there', async () => {
    const chat = fromOwner(ownerMsg({ id: 'm1', body: 'Help chat question' }))
    const wa = fromOwner(ownerMsg({ id: 'm2', channel: 'whatsapp', body: 'WhatsApp question' }))
    person = personDetail({ phone: '+15555550123', channels: [channelState('chat'), channelState('whatsapp')], replyChannel: 'chat' })
    timeline = { all: [chat, wa], whatsapp: [wa] }
    show()
    expect(await screen.findByText('Help chat question')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'WhatsApp · ecom number' })).toBeTruthy()
    expect(screen.getByText('Reply goes to Help chat')).toBeTruthy()
    const channels = screen.getByRole('group', { name: 'Filter by channel' })
    expect(within(channels).getAllByRole('button').map(b => b.textContent)).toEqual(['All', 'Help chat', 'WhatsApp'])
    fireEvent.click(within(channels).getByRole('button', { name: 'WhatsApp' }))
    await waitFor(() => expect(screen.queryByText('Help chat question')).toBeNull())
    expect(callsTo(/\/people\/c1\/messages\?limit=50&channel=whatsapp$/)).toHaveLength(1)
    expect(await screen.findByText('WhatsApp question')).toBeTruthy()
    // One channel shown: no channel marks.
    expect(screen.queryByRole('img', { name: 'WhatsApp · ecom number' })).toBeNull()
    expect(screen.getByText('Reply goes to WhatsApp')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Answering on WhatsApp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(bodies(/\/people\/c1\/messages$/, 'POST')).toEqual([{ channel: 'whatsapp', body: 'Answering on WhatsApp', kind: 'message' }]))
  })

  it('changes the status and the assignee', async () => {
    show()
    await screen.findByText('My store is slow')
    fireEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Resolved' }))
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Resolved' }).getAttribute('aria-pressed')).toBe('true'))
    const assignee = () => screen.getByRole('button', { name: /^Assignee/ })
    fireEvent.click(assignee())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Assign to me' }))
    await waitFor(() => expect(assignee().textContent).toContain('Assignee: You'))
    fireEvent.click(assignee())
    expect(await screen.findByRole('menuitem', { name: 'Other Agent' })).toBeTruthy()
    // Owners go to a person, not a team; the members leave out whoever is signed in.
    expect(screen.queryByRole('menuitem', { name: 'Support' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Test Agent' })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Other Agent' }))
    await waitFor(() => expect(assignee().textContent).toContain('Assignee: Other Agent'))
    fireEvent.click(assignee())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unassigned' }))
    await waitFor(() => expect(assignee().textContent).toContain('Assignee: Unassigned'))
    expect(bodies(/\/people\/c1$/, 'PATCH')).toEqual([{ status: 'resolved' }, { assigneeId: 'u1' }, { assigneeId: 'u2' }, { assigneeRole: null, assigneeId: null }])
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'resolved', assigneeId: null, assigneeRole: null }))
  })

  it('lets the team take a lead over from the workflow, hand it back and give it to a team', async () => {
    person = leadPerson({ team: teamConv({ handoffReason: 'Wants a demo' }) })
    timeline = { all: [fromTeam(teamMsg({ body: 'Can you call me?' }))] }
    show('w1')
    expect(await screen.findByText('Can you call me?')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'WhatsApp · Team WhatsApp number' })).toBeTruthy()
    expect(screen.getByText('Handed off: Wants a demo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show contact details' })).toBeTruthy()
    expect(screen.getByText(/A workflow runs this lead/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }))
    expect(await screen.findByText("You took over: the workflow's WhatsApp steps and follow-ups are paused.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hand back to workflow' }))
    expect(await screen.findByRole('button', { name: 'Take over' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Assignee/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Support' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Assignee/ }).textContent).toContain('Support team'))
    expect(bodies(/\/people\/w1$/, 'PATCH')).toEqual([{ takeover: true }, { takeover: false }, { assigneeRole: 'support', assigneeId: null }])
    // The hand-over note closes with its "×"; this hand-over stays closed on this device.
    fireEvent.click(within(screen.getByRole('note')).getByRole('button', { name: 'Close note' }))
    expect(screen.queryByText('Handed off: Wants a demo')).toBeNull()
  })

  it('on a phone: the name, one status line, the main action, and the other rows gone', async () => {
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: /max-width/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
    try {
      show()
      await screen.findByText('My store is slow')
      const line = () => document.querySelector('[data-chat-status]')?.textContent
      expect(line()).toBe('Unassigned')
      expect(screen.queryByRole('group', { name: 'Status' })).toBeNull()
      expect(screen.queryByText('Test Store · owner@example.test')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }))
      await waitFor(() => expect(line()).toBe('You'))
      expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull()
      expect(bodies(/\/people\/c1$/, 'PATCH')).toContainEqual({ assigneeId: 'u1' })
      // The rest are rows of the "…" menu.
      expect(screen.getByRole('menuitem', { name: /^Assignee/ })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Chat language' })).toBeTruthy()
    } finally {
      window.matchMedia = mm
    }
  })

  it("shows their words in the member's chat language, the original one tap away", async () => {
    timeline = { all: [fromOwner(ownerMsg({ id: 'hi1', body: 'मेरा स्टोर बहुत धीमा है' }))] }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) =>
      /\/people\/c1\/translate$/.test(String(input)) ? json({ translations: { hi1: 'My store is very slow' }, skipped: [], walletEmpty: false }) : base(input, init)
    )
    show()
    expect(await screen.findByText('My store is very slow')).toBeTruthy()
    expect(bodies(/\/people\/c1\/translate$/, 'POST')).toEqual([{ lang: 'en', ids: ['hi1'] }])
    fireEvent.click(screen.getByRole('button', { name: 'Translated from Hindi · Show original' }))
    expect(screen.getByText('मेरा स्टोर बहुत धीमा है')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show translation' }))
    expect(screen.getByText('My store is very slow')).toBeTruthy()
  })

  it('says why the person could not be loaded', async () => {
    personStatus = 404
    show()
    expect((await screen.findByRole('alert')).textContent).toBe('Not found')
    fireEvent.click(screen.getByRole('button', { name: /Inbox/ }))
    expect(onClose).toHaveBeenCalled()
  })
})
