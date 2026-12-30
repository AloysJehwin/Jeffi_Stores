import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { invalidateEnrichmentStatus } from '@/components/admin/ai/useEnrichmentEnabled'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

let enabled: boolean
let postResponse: () => Response
let fetchMock: ReturnType<typeof vi.fn>

function mount(props: Partial<React.ComponentProps<typeof AIEnrichButton>> = {}) {
  render(
    <AdminScopesProvider role="staff" scopes={['products:write', 'catalog_enrichment:write']}>
      <AIEnrichButton fieldLabel="Title" value="shirt" onChange={vi.fn()} scope="products:write" {...props}>
        <input aria-label="field" />
      </AIEnrichButton>
    </AdminScopesProvider>
  )
}

const sparkle = () => screen.queryByRole('button', { name: 'AI enrich' })

beforeEach(() => {
  enabled = false
  postResponse = () => json({ result: 'better shirt' })
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? postResponse() : json({ enabled })))
  vi.stubGlobal('fetch', fetchMock)
  invalidateEnrichmentStatus()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AIEnrichButton enrichment gate', () => {
  it('is hidden while enrichment is off, but the wrapped input stays', async () => {
    mount()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.getByLabelText('field')).toBeTruthy()
    expect(sparkle()).toBeNull()
  })

  it('is shown when enrichment is on', async () => {
    enabled = true
    mount()
    expect(await screen.findByRole('button', { name: 'AI enrich' })).toBeTruthy()
  })

  it('asks once for many buttons', async () => {
    enabled = true
    mount()
    mount()
    await screen.findAllByRole('button', { name: 'AI enrich' })
    expect(fetchMock.mock.calls.filter(([, i]) => !i?.method)).toHaveLength(1)
  })

  it('leaves aiFill callers alone', () => {
    mount({ aiFill: vi.fn() })
    expect(sparkle()).toBeTruthy()
  })

  it('a 403 enrichment_off shows the error', async () => {
    enabled = true
    postResponse = () => json({ error: 'AI enrichment is switched off', code: 'enrichment_off' }, 403)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'AI enrich' }))
    expect(await screen.findByText('AI enrichment is switched off')).toBeTruthy()
  })
})
