import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent } from '@testing-library/react'
import SupportTabs from '@controller/components/controller/support/SupportTabs'
import { fromOwner, inboxPerson, ownerMsg, personDetail } from './support-fixtures'

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const LIST = '/api/admin/ecom/support/people'

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async (input: string) => {
    const url = String(input)
    if (url.endsWith('/team-whatsapp/status')) return json({ bound: true, number: '+15555550100', provider: null, pending: false, bindHref: '/providers/numbers#team' })
    if (url.startsWith(`${LIST}?`)) return json({ people: [inboxPerson()], counts: { open: 1, unassigned: 0 }, nextCursor: null })
    if (url.startsWith(`${LIST}/c1/messages?`)) return json({ messages: [fromOwner(ownerMsg({ body: 'Is my store down?' }))], hasMore: false, nextCursor: null })
    if (url === `${LIST}/c1`) return json({ person: personDetail() })
    if (url === '/api/admin/ecom/support/canned') return json({ replies: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('SupportTabs', () => {
  it('opens the person of an old Team WhatsApp link in the one inbox', async () => {
    window.history.replaceState({}, '', '/support?tab=team&c=c1')
    render(<SupportTabs me="u1" meName="Test Agent" initialTab="team" initialId="c1" />)
    expect(window.location.search).toBe('?c=c1')
    expect(await screen.findByText('Is my store down?')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([u]) => String(u) === `${LIST}/c1`)).toBe(true)
    expect(screen.getByRole('button', { name: 'Back to inbox' })).toBeTruthy()
  })

  it('opens canned replies as a panel with a way back', async () => {
    render(<SupportTabs me="u1" meName="Test Agent" />)
    await screen.findByText('Test Owner')
    fireEvent.click(screen.getByRole('button', { name: 'Canned replies' }))
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('canned')
    expect(screen.getByRole('heading', { name: 'Canned replies' })).toBeTruthy()
    expect(await screen.findByText('No canned replies yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Inbox' }))
    expect(window.location.search).toBe('')
    expect(screen.queryByRole('heading', { name: 'Canned replies' })).toBeNull()
    expect(screen.getByText('Test Owner')).toBeTruthy()
  })

  it('starts on canned replies for ?tab=canned', async () => {
    render(<SupportTabs me="u1" meName="Test Agent" initialTab="canned" />)
    expect(screen.getByRole('heading', { name: 'Canned replies' })).toBeTruthy()
    expect(await screen.findByText('No canned replies yet')).toBeTruthy()
  })
})

describe('SupportTabs incidents', () => {
  const INCIDENTS = '/api/admin/ecom/support/incidents'
  const IID = '11111111-1111-4111-8111-111111111111'
  const incident = { id: IID, number: 7, title: 'Checkout fails', area: 'checkout', detail: null, severity: 'major', status: 'investigating', ownerId: null, ownerName: null, reports: 1, untold: 1, firstReportedAt: '2026-12-29T10:00:00.000Z', answeredAt: null, fixedAt: null, closedAt: null, notifiedAt: null, createdAt: '2026-12-29T10:00:00.000Z', updatedAt: '2026-12-29T10:00:00.000Z' }
  const report = { id: 'r1', source: 'owner', conversationId: 'c1', ownerId: 'o1', tenantId: 't1', name: 'Test Owner', store: 'Test Store', channel: 'chat', excerpt: 'Is my store down?', media: [], reportedAt: '2026-12-29T10:00:00.000Z', notify: null }

  beforeEach(() => {
    const inbox = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith(`${INCIDENTS}?`)) return json({ incidents: [incident], counts: { open: 1 }, cards: { open: 1, critical: 0, answerMinutes: null, fixMinutes: null }, nextCursor: null })
      if (url.startsWith(`${INCIDENTS}/suggestions`)) return json({ suggestions: [], matches: [], said: null, media: [] })
      if (url === `${INCIDENTS}/${IID}`) return json({ incident, reports: [report], events: [] })
      return inbox(input, init)
    })
  })

  it('keeps incidents as a tab of the one Support area, with the inbox a click away', async () => {
    render(<SupportTabs me="u1" meName="Test Agent" />)
    await screen.findByText('Test Owner')
    fireEvent.click(screen.getByRole('tab', { name: 'Incidents' }))
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('incidents')
    fireEvent.click(await screen.findByRole('button', { name: /Checkout fails/ }))
    expect(new URLSearchParams(window.location.search).get('i')).toBe(IID)
    fireEvent.click(await screen.findByRole('button', { name: 'Open the conversation with Test Owner' }))
    expect(window.location.search).toBe('?c=c1')
    expect(await screen.findByText('Is my store down?')).toBeTruthy()
  })

  it('opening an incident from the list is a step the back gesture undoes, and the list keeps its search', async () => {
    window.history.replaceState({}, '', '/support?tab=incidents')
    render(<SupportTabs me="u1" meName="Test Agent" initialTab="incidents" />)
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search title or #number' }), { target: { value: 'checkout' } })
    const steps = window.history.length
    fireEvent.click(await screen.findByRole('button', { name: /Checkout fails/ }))
    expect(await screen.findByRole('heading', { name: '#7 Checkout fails' })).toBeTruthy()
    expect(window.history.length).toBe(steps + 1)
    expect(window.history.state).toMatchObject({ supportIncidentFrom: 'incidents' })
    // What the back gesture does: the browser is at the list's address again and says so.
    window.history.replaceState({}, '', '/support?tab=incidents')
    fireEvent(window, new PopStateEvent('popstate'))
    expect(await screen.findByRole('button', { name: /Checkout fails/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '#7 Checkout fails' })).toBeNull()
    expect((screen.getByRole('searchbox', { name: 'Search title or #number' }) as HTMLInputElement).value).toBe('checkout')
  })

  it('the back arrow takes back that step, so the list is behind it once, as before', async () => {
    window.history.replaceState({}, '', '/support?tab=incidents')
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {
      window.history.replaceState({}, '', '/support?tab=incidents')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    render(<SupportTabs me="u1" meName="Test Agent" initialTab="incidents" />)
    fireEvent.click(await screen.findByRole('button', { name: /Checkout fails/ }))
    await screen.findByRole('heading', { name: '#7 Checkout fails' })
    fireEvent.click(screen.getByRole('button', { name: 'Incidents' }))
    expect(back).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: /Checkout fails/ })).toBeTruthy()
    back.mockRestore()
  })

  it('opens the incident of an ?i= link', async () => {
    render(<SupportTabs me="u1" meName="Test Agent" initialTab="incidents" initialIncident={IID} />)
    expect(await screen.findByRole('heading', { name: '#7 Checkout fails' })).toBeTruthy()
  })
})
