import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import IncidentsPanel from '@controller/components/controller/support/incidents/IncidentsPanel'
import IncidentSuggestions from '@controller/components/controller/support/incidents/IncidentSuggestions'
import { detail, IID, incident, NOW } from './incident-fixtures'

const h = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))

const BASE = '/api/admin/ecom/support/incidents'
const NEW_ID = '99999999-9999-4999-8999-999999999999'
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const LOGO = incident({ id: '88888888-8888-4888-8888-888888888888', number: 8, title: 'Logo upload', status: 'new', severity: 'critical', area: 'admin', reports: 3 })
const list = (incidents = [incident(), LOGO]) => ({ incidents, counts: { open: 2, all: 5, new: 1, investigating: 1 }, cards: { open: 2, critical: 1, answerMinutes: 12, fixMinutes: 150 }, nextCursor: null })
const SUGGEST = {
  suggestions: [
    {
      key: 'c2', words: ['checkout', 'error'], people: 2,
      items: [
        { source: 'owner', conversationId: 'c2', name: 'Asha', store: 'Asha Store', channel: 'chat', text: 'Checkout shows an error. Please help', at: NOW },
        { source: 'team', conversationId: 'w1', name: 'Lead Person', store: null, channel: 'whatsapp', text: 'error at checkout', at: NOW },
      ],
    },
  ],
  matches: [], said: null, media: [],
}
let listed = list()
let suggested: unknown = SUGGEST

beforeEach(() => {
  h.canWrite = true
  listed = list()
  suggested = SUGGEST
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith(`${BASE}/suggestions`)) return json(suggested)
    if (url.startsWith(`${BASE}?`)) return json(listed)
    if (url === BASE && init?.method === 'POST') return json(detail({ incident: incident({ id: NEW_ID }) }), 201)
    if (url === `${BASE}/${IID}`) return json(detail())
    if (url.endsWith('/members')) return json({ members: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const urls = () => fetchMock.mock.calls.map(([u]) => String(u))

describe('IncidentsPanel', () => {
  it('shows the cards and the list; a row opens the incident', async () => {
    const onSelect = vi.fn()
    render(<IncidentsPanel selected={null} onSelect={onSelect} onOpenConversation={vi.fn()} />)
    expect(await screen.findByText('Logo upload')).toBeTruthy()
    expect(screen.getByText('Open incidents')).toBeTruthy()
    expect(screen.getByText('1 critical')).toBeTruthy()
    expect(screen.getByText('12 min')).toBeTruthy()
    expect(screen.getByText('2 h 30 min')).toBeTruthy()
    expect(screen.getByText('Being fixed', { exact: false })).toBeTruthy()
    expect(urls()).toContain(`${BASE}?status=open`)
    fireEvent.click(screen.getByRole('button', { name: /Logo upload/ }))
    expect(onSelect).toHaveBeenCalledWith(LOGO.id)
  })

  it('switches the state and searches', async () => {
    render(<IncidentsPanel selected={null} onSelect={vi.fn()} onOpenConversation={vi.fn()} />)
    await screen.findByText('Logo upload')
    fireEvent.click(screen.getByRole('tab', { name: /^Fixed/ }))
    await waitFor(() => expect(urls()).toContain(`${BASE}?status=fixed`))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search title or #number' }), { target: { value: ' #7 ' } })
    await waitFor(() => expect(urls()).toContain(`${BASE}?status=fixed&q=%237`))
  })

  it('says when nothing is open', async () => {
    listed = list([])
    render(<IncidentsPanel selected={null} onSelect={vi.fn()} onOpenConversation={vi.fn()} />)
    expect(await screen.findByText('No open incidents')).toBeTruthy()
  })

  it('opens a suggestion as one incident with everyone who wrote', async () => {
    const onSelect = vi.fn()
    render(<IncidentsPanel selected={null} onSelect={onSelect} onOpenConversation={vi.fn()} />)
    expect(await screen.findByText('2 people wrote about: checkout, error')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText('error at checkout')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open incident' }))
    expect(await screen.findByText('With 2 reports')).toBeTruthy()
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Checkout shows an error')
    fireEvent.click(screen.getByRole('button', { name: 'Create incident' }))
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(NEW_ID))
    const [, init] = fetchMock.mock.calls.find(([u, i]) => u === BASE && i?.method === 'POST')!
    expect(JSON.parse(init.body)).toEqual({
      title: 'Checkout shows an error', area: 'other', severity: 'minor', ownerId: null,
      reports: [{ conversationId: 'c2', excerpt: 'Checkout shows an error. Please help' }, { conversationId: 'w1', excerpt: 'error at checkout' }],
    })
  })

  it('lets read-only members look but not open incidents', async () => {
    h.canWrite = false
    render(<IncidentsPanel selected={null} onSelect={vi.fn()} onOpenConversation={vi.fn()} />)
    await screen.findByText('Logo upload')
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open incident' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New incident' })).toBeNull()
  })

  it('shows one incident when it is picked', async () => {
    render(<IncidentsPanel selected={IID} onSelect={vi.fn()} onOpenConversation={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: '#7 Checkout fails' })).toBeTruthy()
  })
})

describe('IncidentSuggestions', () => {
  it('shows nothing while nobody writes about the same thing', async () => {
    suggested = { suggestions: [], matches: [], said: null, media: [] }
    const { container } = render(<IncidentSuggestions onCreate={vi.fn()} />)
    await waitFor(() => expect(urls()).toContain(`${BASE}/suggestions`))
    expect(container.textContent).toBe('')
  })
})
