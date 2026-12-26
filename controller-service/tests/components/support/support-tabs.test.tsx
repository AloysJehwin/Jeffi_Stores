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
