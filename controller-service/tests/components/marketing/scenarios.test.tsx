import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { field, stubApi, type Call } from './helpers'

const h = vi.hoisted(() => ({ push: vi.fn(), showToast: vi.fn(), showConfirm: vi.fn(async () => true) }))
vi.mock('next/navigation', async importOriginal => ({ ...(await importOriginal<any>()), useRouter: () => ({ push: h.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<any>()), useToast: () => ({ showToast: h.showToast, showConfirm: h.showConfirm }) }))
vi.mock('@/contexts/ConfirmContext', async importOriginal => ({ ...(await importOriginal<any>()), useConfirm: () => vi.fn(async () => true) }))

import ScenarioList from '@controller/app/(controller)/controller/marketing/campaigns/_components/ScenarioList'

const API = '/api/controller/marketing/campaigns'
const row = (key: string, over: Record<string, unknown> = {}) => ({ key, after: 24, template: 'missing', campaign: null, people: 3, held: 0, email: 3, whatsapp: 0, ...over })
const none = { click: 0, sent: 0 }
const brought = { signed_up: none, started: none, paid: { click: 1, sent: 1 }, monthly: { click: 2654, sent: 0 }, back: { click: 0, sent: 3 } }
const running = { id: 'c1', status: 'running', sent: 4, opened: 2, clicked: 1, brought }
const person = { name: 'Asha', email: 'asha@example.com', phone: null, company: 'Asha Textiles', city: 'Madurai', consent: 'opted_in', unsubscribed: false, written_at: null, hold: null }

const serve = (rows: unknown[], people: unknown[] = [person]) => (c: Call) => {
  if (c.url === `${API}/pause`) return { json: { days: 3 } }
  if (c.url === `${API}/scenarios`) return { json: { scenarios: rows } }
  if (c.url.startsWith(`${API}/scenarios/`)) return { json: c.method === 'POST' ? { campaign: { id: 'c9' } } : { after: 24, people } }
}

beforeEach(() => {
  h.push.mockReset()
  h.showToast.mockReset()
  h.showConfirm.mockReset().mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ScenarioList', () => {
  it('says who matches and which template WhatsApp still needs; setting up opens the draft', async () => {
    const calls = stubApi(serve([row('signup_not_started')]))
    render(<ScenarioList canWrite />)
    expect(await screen.findByText(/merchants\/shop_not_started/)).toBeTruthy()
    expect(screen.getByText('Not set up')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Set up' }))
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/marketing/campaigns/c9'))
    expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: `${API}/scenarios/signup_not_started`, body: { after: 24 } })
  })

  it('keeps customers apart from people with nothing online yet', async () => {
    stubApi(serve([row('shop_empty', { after: 3, template: null }), row('site_unpublished', { after: 3, template: null })]))
    render(<ScenarioList canWrite={false} />)
    const names = (heading: string) => Array.from(screen.getByRole('heading', { name: heading }).closest('section')!.querySelectorAll('p')).map(p => p.textContent).join(' ')
    await screen.findByText('Shop live, no products yet')
    expect(names('Customers')).toContain('Goes out 3 days after the shop went live.')
    expect(names('Not online yet')).toContain('Goes out 3 days after their last change.')
  })

  it('turns a draft on only after a yes, and pauses a running one', async () => {
    const calls = stubApi(serve([row('plan_unpaid', { template: 'approved', campaign: { ...running, id: 'c2', status: 'draft', sent: 0, opened: 0, clicked: 0 } }), row('owner_away', { template: 'approved', campaign: running })]))
    render(<ScenarioList canWrite />)
    h.showConfirm.mockResolvedValueOnce(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(h.showConfirm).toHaveBeenCalled())
    expect(calls.some(c => c.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: `${API}/c2/action`, body: { action: 'schedule' } }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Pause' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(calls.filter(c => c.method === 'POST').at(-1)).toMatchObject({ url: `${API}/c1/action`, body: { action: 'pause' } }))
  })

  it('says what a scenario brought once it has written to somebody', async () => {
    stubApi(serve([row('plan_unpaid', { template: 'approved', campaign: running }), row('owner_away')]))
    render(<ScenarioList canWrite />)
    expect(await screen.findByText('Within 14 days of a message')).toBeTruthy()
    expect(screen.getByText('Paid a plan').nextSibling?.textContent).toBe('2')
    expect(screen.getByText('Signed in again').nextSibling?.textContent).toBe('3')
  })

  it('says who waits, why, and until when', async () => {
    const held = (name: string, hold: unknown) => ({ ...person, name, email: `${name}@example.com`, hold })
    const people = [held('Ravi', { reason: 'message', until: '2027-01-02T06:30:00.000Z' }), held('Mina', { reason: 'support', until: null })]
    stubApi(serve([row('plan_unpaid', { held: 2 })], people))
    render(<ScenarioList canWrite={false} />)
    expect(await screen.findByText(/^2 people are on hold/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show people' }))
    expect((await screen.findAllByText(/Free again on 2 Jan 2027/)).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Got another message lately').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Free once the conversation is closed').length).toBeGreaterThan(0)
  })

  it('sets the days between two messages, for writers and within the limits', async () => {
    const calls = stubApi(serve([row('plan_unpaid')]))
    render(<ScenarioList canWrite />)
    await screen.findByText('One message per person')
    expect(screen.getByText(/Outreach itself doesn't wait\..*as long as the campaign runs\./)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    fireEvent.change(field('Days between two messages'), { target: { value: '0' } })
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(field('Days between two messages'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: `${API}/pause`, body: { days: 5 } }))
  })

  it('shows the people, follows a new wait and saves it', async () => {
    const calls = stubApi(serve([row('plan_unpaid', { template: 'approved', campaign: running })]))
    render(<ScenarioList canWrite />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show people' }))
    expect((await screen.findAllByText('Asha')).length).toBeGreaterThan(0)
    fireEvent.change(field('Wait (hours)'), { target: { value: '48' } })
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/scenarios/plan_unpaid?after=48'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Save the wait' }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: `${API}/scenarios/plan_unpaid`, body: { after: 48 } }))
    expect(h.push).not.toHaveBeenCalled()
  })

  it('gives readers no switch', async () => {
    stubApi(serve([row('plan_unpaid', { campaign: running })]))
    render(<ScenarioList canWrite={false} />)
    expect(await screen.findByRole('button', { name: 'Show people' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
  })
})
