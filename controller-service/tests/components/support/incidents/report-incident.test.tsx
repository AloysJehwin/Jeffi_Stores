import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import ReportIncident from '@controller/components/controller/support/incidents/ReportIncident'
import { personDetail } from '../support-fixtures'
import { detail, IID, incident, media, NOW } from './incident-fixtures'

const h = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))

const BASE = '/api/admin/ecom/support/incidents'
const NEW_ID = '99999999-9999-4999-8999-999999999999'
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const SAID = { source: 'owner', conversationId: 'c1', name: 'Test Owner', store: 'Test Store', channel: 'chat', text: 'Checkout is broken. Cards fail', at: NOW }
let added = true

beforeEach(() => {
  h.canWrite = true
  added = true
  fetchMock.mockReset().mockImplementation(async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith(`${BASE}/suggestions?c=`)) return json({ suggestions: [], said: SAID, matches: [incident()], media: [media()] })
    if (url === `${BASE}/${IID}/reports`) return json({ added, ...detail() }, added ? 201 : 200)
    if (url === BASE && init?.method === 'POST') return json(detail({ incident: incident({ id: NEW_ID, number: 9 }) }), 201)
    if (url.endsWith('/members')) return json({ members: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const body = (url: string) => JSON.parse(fetchMock.mock.calls.find(([u, i]) => u === url && i?.method === 'POST')![1].body)

describe('ReportIncident', () => {
  it('adds what they wrote and sent to the closest open incident', async () => {
    const onOpen = vi.fn()
    render(<ReportIncident person={personDetail()} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report as incident' }))
    const words = (await screen.findByLabelText('What Test Owner wrote')) as HTMLTextAreaElement
    await waitFor(() => expect(words.value).toBe('Checkout is broken. Cards fail'))
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${BASE}/suggestions?c=c1`)
    expect(screen.getByRole('link', { name: 'Open screen.jpg' })).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Add the file they sent' }) as HTMLElement).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Add here' }))
    expect(await screen.findByText('Added to incident #7.')).toBeTruthy()
    expect(body(`${BASE}/${IID}/reports`)).toEqual({ conversationId: 'c1', excerpt: 'Checkout is broken. Cards fail', media: true })
    fireEvent.click(screen.getByRole('button', { name: 'Open #7' }))
    expect(onOpen).toHaveBeenCalledWith(IID)
  })

  it('can leave the files out, and says when it was there already', async () => {
    added = false
    render(<ReportIncident person={personDetail()} onOpen={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report as incident' }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Add the file they sent' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add here' }))
    expect(await screen.findByText('This conversation is already in incident #7.')).toBeTruthy()
    expect(body(`${BASE}/${IID}/reports`).media).toBe(false)
  })

  it('opens a new incident with this report', async () => {
    render(<ReportIncident person={personDetail()} onOpen={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report as incident' }))
    await screen.findByText('#7 Checkout fails')
    fireEvent.click(screen.getByRole('button', { name: 'New incident' }))
    // The team writes the title everyone on it reads; never the reporter's own words.
    const title = (await screen.findByLabelText('Title')) as HTMLInputElement
    expect(title.value).toBe('')
    expect(title.placeholder).toBe('For example: Payment fails at checkout')
    expect((screen.getByRole('button', { name: 'Create incident' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(title, { target: { value: 'Card payments fail' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create incident' }))
    expect(await screen.findByText('Added to incident #9.')).toBeTruthy()
    expect(body(BASE)).toMatchObject({ title: 'Card payments fail', area: 'checkout' })
    expect(body(BASE).reports).toEqual([{ conversationId: 'c1', excerpt: 'Checkout is broken. Cards fail', media: true }])
  })

  it('is not there for read-only members', () => {
    h.canWrite = false
    const { container } = render(<ReportIncident person={personDetail()} onOpen={vi.fn()} />)
    expect(container.textContent).toBe('')
  })
})
