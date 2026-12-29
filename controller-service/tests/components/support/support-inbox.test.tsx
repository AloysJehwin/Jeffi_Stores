import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import SupportInbox from '@controller/components/controller/support/SupportInbox'
import type { InboxPerson } from '@controller/lib/owner-support/inbox-types'
import { fromOwner, inboxPerson, ownerMsg, personDetail } from './support-fixtures'

const h = vi.hoisted(() => ({ canWrite: false }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const LIST = '/api/admin/ecom/support/people'
const lists = () => fetchMock.mock.calls.map(([u]) => String(u)).filter(u => u.startsWith(`${LIST}?`))

const owner = inboxPerson({ unread: 2, channels: ['chat', 'email'] })
const lead = inboxPerson({
  key: 'phone:5555550142', id: 'w1', name: 'Lead Person', store: 'Lead Shop', phone: '+15555550142', email: null, ownerId: null, tenantId: null,
  automated: true, channels: ['whatsapp'], lastChannel: 'whatsapp', preview: { text: 'Sure, sending the link', from: 'team', authorId: 'u1' },
})
let page1: InboxPerson[]
let page2: InboxPerson[]
let next: string | null
let counts: Record<string, number>
let bound: boolean

beforeEach(() => {
  h.canWrite = false
  page1 = [owner, lead]
  page2 = []
  next = null
  counts = { open: 2, unassigned: 0, mine: 0, pending: 0, automated: 1 }
  bound = true
  fetchMock.mockReset().mockImplementation(async (input: string) => {
    const url = String(input)
    if (url.endsWith('/team-whatsapp/status')) return json({ bound, number: bound ? '+15555550100' : null, provider: null, pending: false, bindHref: '/providers/numbers#team' })
    if (url.startsWith(`${LIST}?`)) return json(url.includes('cursor=cur2') ? { people: page2, counts, nextCursor: null } : { people: page1, counts, nextCursor: next })
    if (url.startsWith(`${LIST}/c1/messages?`)) return json({ messages: [fromOwner(ownerMsg({ body: 'Can you check my order?' }))], hasMore: false, nextCursor: null })
    if (url === `${LIST}/c1`) return json({ person: personDetail() })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

const views = () => within(screen.getByRole('group', { name: 'Filter conversations' }))

describe('SupportInbox', () => {
  it('lists each person once with their channels, unread count and last message', async () => {
    render(<SupportInbox me="u1" meName="Test Agent" />)
    expect(await screen.findByText('Test Owner')).toBeTruthy()
    expect(lists()[0]).toBe(`${LIST}?view=open`)
    const row = screen.getByText('Test Owner').closest('button') as HTMLElement
    expect(within(row).getByRole('img', { name: 'Help chat' })).toBeTruthy()
    expect(within(row).getByRole('img', { name: 'Email' })).toBeTruthy()
    expect(within(row).getByLabelText('2 unread')).toBeTruthy()
    expect(within(row).getByText('My store is slow')).toBeTruthy()
    const leadRow = screen.getByText('Lead Person').closest('button') as HTMLElement
    expect(within(leadRow).getByText('You: Sure, sending the link')).toBeTruthy()
    expect(within(leadRow).getByText('Automated')).toBeTruthy()
    expect(screen.getAllByText('Test Owner')).toHaveLength(1)
    expect(screen.getByText('2 open')).toBeTruthy()
    expect(views().getByRole('button', { name: /^Open\s*2$/ }).getAttribute('aria-pressed')).toBe('true')
    // Writing needs support:write.
    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull()
  })

  it('asks again for each view, channel and search', async () => {
    render(<SupportInbox me="u1" meName="Test Agent" />)
    await screen.findByText('Test Owner')
    fireEvent.click(views().getByRole('button', { name: 'Pending' }))
    await waitFor(() => expect(lists()).toContain(`${LIST}?view=pending`))
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by channel' })).getByRole('button', { name: 'WhatsApp' }))
    await waitFor(() => expect(lists()).toContain(`${LIST}?view=pending&channel=whatsapp`))
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'lead' } })
    await waitFor(() => expect(lists()).toContain(`${LIST}?view=pending&channel=whatsapp&q=lead`))
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect((screen.getByLabelText('Search conversations') as HTMLInputElement).value).toBe('')
  })

  it('loads the next page with its cursor and never shows a person twice', async () => {
    next = 'cur2'
    page2 = [owner, inboxPerson({ key: 'owner:o2', id: 'c2', name: 'Second Owner', store: 'Second Store', ownerId: 'o2', email: 'second@example.test' })]
    render(<SupportInbox me="u1" meName="Test Agent" />)
    await screen.findByText('Test Owner')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Second Owner')).toBeTruthy()
    expect(lists()).toContain(`${LIST}?view=open&cursor=cur2`)
    expect(screen.getAllByText('Test Owner')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('opens a person: ?c= in the address, their thread loads and the unread count clears', async () => {
    window.history.replaceState({}, '', '/?tab=team')
    render(<SupportInbox me="u1" meName="Test Agent" />)
    fireEvent.click(await screen.findByText('Test Owner'))
    expect(window.location.search).toBe('?c=c1')
    expect(screen.queryByLabelText('2 unread')).toBeNull()
    expect(await screen.findByText('Can you check my order?')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([u]) => String(u) === `${LIST}/c1`)).toBe(true)
    expect(screen.getByRole('button', { name: 'Back to inbox' })).toBeTruthy()
  })

  it('lands on Unassigned when someone is waiting', async () => {
    counts = { ...counts, unassigned: 1 }
    render(<SupportInbox me="u1" meName="Test Agent" />)
    await waitFor(() => expect(lists()).toContain(`${LIST}?view=unassigned`))
    expect(views().getByRole('button', { name: /^Unassigned\s*1$/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('says when no Team number is bound, and lets writers start a conversation', async () => {
    bound = false
    h.canWrite = true
    render(<SupportInbox me="u1" meName="Test Agent" />)
    const notice = await screen.findByRole('note')
    expect(notice.textContent).toContain('No Team WhatsApp number is bound')
    expect(within(notice).getByRole('link', { name: /^Bind one in Providers/ }).getAttribute('href')).toBe('/providers/numbers#team')
    // The note closes with its "×" and stays closed on this device.
    fireEvent.click(within(notice).getByRole('button', { name: 'Close note' }))
    expect(screen.queryByRole('note')).toBeNull()
    expect(localStorage.getItem('closed-note:support-team-number')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(screen.getByRole('dialog', { name: 'New conversation' })).toBeTruthy()
  })
})
