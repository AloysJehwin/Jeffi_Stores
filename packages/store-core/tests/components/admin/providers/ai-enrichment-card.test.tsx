import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AiEnrichmentCard from '@/components/admin/providers/AiEnrichmentCard'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const URL_ = '/api/admin/settings/ai-enrichment'
const quote = { perCallInr: 0.75, basis: 'tokens', recentAvgInr: 0.4, recentCalls: 12 }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let status: Record<string, unknown>
let putResponse: () => Response
let fetchMock: ReturnType<typeof vi.fn>

const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')

// The owner holds the credentials scope the route now needs; 'staff' is no stored role and may hold neither.
function mount(scopes = ['settings:write', 'credentials:write']) {
  render(
    <AdminScopesProvider role="super_admin" scopes={scopes}>
      <AiEnrichmentCard />
    </AdminScopesProvider>
  )
}

beforeEach(() => {
  status = { enabled: false, priceAckInr: null, changedBy: null, changedAt: null, quote }
  putResponse = () => json({ ok: true })
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).startsWith(URL_) && init?.method === 'PUT') return putResponse()
    return json(status)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AiEnrichmentCard', () => {
  it('loads and shows it is off', async () => {
    mount()
    expect(await screen.findByText('Off: AI enrich buttons are hidden')).toBeTruthy()
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  })

  it('shows the price in a dialog and does not save until confirmed', async () => {
    mount()
    fireEvent.click(await screen.findByRole('switch'))
    expect(await screen.findByText(/Up to .*0\.75 per call/)).toBeTruthy()
    expect(screen.getByText(/100 calls = up to about .*75\.00/)).toBeTruthy()
    expect(screen.getByText(/Your last 30 days: .*0\.40 on average per call, 12 calls/)).toBeTruthy()
    expect(puts()).toHaveLength(0)
  })

  it('confirming sends the price the admin was shown', async () => {
    mount()
    fireEvent.click(await screen.findByRole('switch'))
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on and accept the charges' }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(JSON.parse(puts()[0][1].body)).toEqual({ enabled: true, confirmPerCallInr: 0.75 })
  })

  it('a 409 swaps in the new price and keeps the dialog open', async () => {
    putResponse = () => json({ error: 'moved', quote: { ...quote, perCallInr: 1.2 } }, 409)
    mount()
    fireEvent.click(await screen.findByRole('switch'))
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on and accept the charges' }))
    expect(await screen.findByText('The price changed. Review the new price and confirm again.')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    putResponse = () => json({ ok: true })
    fireEvent.click(screen.getByRole('button', { name: 'Turn on and accept the charges' }))
    await waitFor(() => expect(puts()).toHaveLength(2))
    expect(JSON.parse(puts()[1][1].body).confirmPerCallInr).toBe(1.2)
  })

  it('turning off saves enabled:false at once', async () => {
    status = { ...status, enabled: true, changedBy: 'owner@x.in', changedAt: '2026-12-01T10:00:00Z' }
    mount()
    fireEvent.click(await screen.findByRole('switch'))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(JSON.parse(puts()[0][1].body)).toEqual({ enabled: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the toggle is disabled without settings:write', async () => {
    mount(['settings:read'])
    const sw = await screen.findByRole('switch')
    expect((sw as HTMLButtonElement).disabled).toBe(true)
  })
})
