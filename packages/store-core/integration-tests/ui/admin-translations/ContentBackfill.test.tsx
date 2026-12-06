import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import ContentBackfill from '@/components/admin/translations/ContentBackfill'

const store = (over: Record<string, unknown> = {}) => ({ pending: 0, failed: 0, ready: 0, monthInr: 0, paused: false, backfill: null, ...over })
const data = (strings: number, storeOver: Record<string, unknown> = {}) => ({
  estimate: {
    locales: { source: 'en', targets: ['hi', 'ta'] },
    strings,
    chars: strings * 20,
    maxInr: strings ? 42.5 : 0,
    entities: [
      { entity: 'product', rows: 2, strings, chars: strings * 20 },
      { entity: 'category', rows: 0, strings: 0, chars: 0 },
    ],
  },
  store: store(storeOver),
})
const ok = (d: unknown) => ({ ok: true, json: async () => d })

describe('ContentBackfill', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    canWrite = true
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue(ok(data(10)))
    vi.stubGlobal('fetch', fetchMock)
  })
  const post = () => fetchMock.mock.calls.find(c => c[1]?.method === 'POST')

  it('shows the estimate as an upper bound', async () => {
    render(<ContentBackfill />)
    expect(await screen.findByText('₹42.5')).toBeInTheDocument()
    expect(screen.getByText('Hindi, Tamil')).toBeInTheDocument()
    expect(screen.getByText(/upper bound/)).toBeInTheDocument()
    expect(screen.getByText('Products')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations/backfill')
  })

  it('disables Start when there is nothing to translate', async () => {
    fetchMock.mockResolvedValue(ok(data(0)))
    render(<ContentBackfill />)
    expect(await screen.findByText('Everything is already translated.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start translating' })).toBeDisabled()
  })

  it('starts with the maximum as the estimate', async () => {
    render(<ContentBackfill />)
    const start = await screen.findByRole('button', { name: 'Start translating' })
    fetchMock.mockResolvedValue(ok({ ok: true, ...data(10, { backfill: { status: 'running', startedAt: '2026-12-01T00:00:00Z', by: null, estimateInr: 42.5, after: {}, done: {} } }) }))
    fireEvent.click(start)
    await waitFor(() => expect(post()).toBeDefined())
    expect(post()![0]).toBe('/api/admin/translations/backfill')
    expect(JSON.parse(post()![1].body)).toEqual({ action: 'start', estimateInr: 42.5 })
  })

  it('pauses, and resumes when paused', async () => {
    const first = render(<ContentBackfill />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(post()).toBeDefined())
    expect(JSON.parse(post()![1].body)).toEqual({ action: 'pause' })
    first.unmount()
    fetchMock.mockClear()
    fetchMock.mockResolvedValue(ok(data(10, { paused: true })))
    render(<ContentBackfill />)
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(post()).toBeDefined())
    expect(JSON.parse(post()![1].body)).toEqual({ action: 'resume' })
  })

  it('shows progress when a backfill exists', async () => {
    fetchMock.mockResolvedValue(ok(data(10, { backfill: { status: 'done', startedAt: '2026-12-01T00:00:00Z', by: null, estimateInr: 42.5, after: {}, done: { product: true } } })))
    render(<ContentBackfill />)
    expect(await screen.findByText('Progress')).toBeInTheDocument()
    expect(screen.getByText('Done')).toBeInTheDocument()
    expect(screen.getByText('Products: done')).toBeInTheDocument()
    expect(screen.getByText('Categories: in progress')).toBeInTheDocument()
  })

  it('hides the controls without write access', async () => {
    canWrite = false
    render(<ContentBackfill />)
    await screen.findByText('₹42.5')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
