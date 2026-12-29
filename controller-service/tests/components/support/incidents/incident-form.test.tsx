import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import IncidentForm from '@controller/components/controller/support/incidents/IncidentForm'
import { detail, IID, incident } from './incident-fixtures'

const BASE = '/api/admin/ecom/support/incidents'
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
let answer: () => Response

beforeEach(() => {
  answer = () => json(detail())
  fetchMock.mockReset().mockImplementation(async (input: string) => (String(input).endsWith('/members') ? json({ members: [{ id: 'u1', name: 'Asha Menon' }] }) : answer()))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const saved = () => fetchMock.mock.calls.find(([u]) => !String(u).endsWith('/members'))

describe('IncidentForm', () => {
  it('edits an incident and keeps what was there', async () => {
    const onSaved = vi.fn()
    render(<IncidentForm open incident={incident({ detail: 'Seen on mobile' })} onClose={vi.fn()} onSaved={onSaved} />)
    expect(screen.getByRole('heading', { name: 'Edit incident #7' })).toBeTruthy()
    const title = screen.getByLabelText('Title') as HTMLInputElement
    expect(title.value).toBe('Checkout fails')
    fireEvent.change(title, { target: { value: 'Checkout fails on mobile' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, init] = saved()!
    expect([url, init.method]).toEqual([`${BASE}/${IID}`, 'PATCH'])
    expect(JSON.parse(init.body)).toEqual({ title: 'Checkout fails on mobile', area: 'checkout', detail: 'Seen on mobile', severity: 'major', ownerId: null })
  })

  it('opens one with its reports and shows what the server says', async () => {
    answer = () => json({ error: 'That member left the team.' }, 400)
    render(<IncidentForm open draft={{ title: 'Logo upload', severity: 'critical', reports: [{ conversationId: 'c1', media: false }] }} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(screen.getByText('With 1 report')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Create incident' }))
    expect((await screen.findByRole('alert')).textContent).toBe('That member left the team.')
    const [url, init] = saved()!
    expect([url, init.method]).toEqual([BASE, 'POST'])
    expect(JSON.parse(init.body)).toEqual({ title: 'Logo upload', area: 'other', severity: 'critical', ownerId: null, reports: [{ conversationId: 'c1', media: false }] })
  })

  it('needs a title', () => {
    render(<IncidentForm open onClose={vi.fn()} onSaved={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Create incident' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
