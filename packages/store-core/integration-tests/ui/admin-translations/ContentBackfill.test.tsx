import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<object>()), useActionToast: () => toast }))

import ContentBackfill from '@/components/admin/translations/ContentBackfill'

const store = (over: Record<string, unknown> = {}) => ({ pending: 0, failed: 0, ready: 0, monthInr: 0, paused: false, backfill: null, ...over })
const data = (strings: number, storeOver: Record<string, unknown> = {}) => ({
  ai: true,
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
    expect(screen.getByText(/dearest model/)).toBeInTheDocument()
    expect(screen.getByText('Products')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations/backfill')
  })

  it('disables both starts when there is nothing to translate', async () => {
    fetchMock.mockResolvedValue(ok(data(0)))
    render(<ContentBackfill />)
    expect(await screen.findByText('Everything is already translated.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Translate (free)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /AI translate/ })).toBeDisabled()
  })

  it.each([
    ['Translate (free)', { action: 'start', engine: 'free' }],
    ['AI translate (up to ₹42.5)', { action: 'start', engine: 'ai', estimateInr: 42.5 }],
  ])('starts with %s', async (button, body) => {
    render(<ContentBackfill />)
    fireEvent.click(await screen.findByRole('button', { name: button }))
    await waitFor(() => expect(post()).toBeDefined())
    expect(post()![0]).toBe('/api/admin/translations/backfill')
    expect(JSON.parse(post()![1].body)).toEqual(body)
  })

  it('offers no AI without it in the plan', async () => {
    fetchMock.mockResolvedValue(ok({ ...data(10), ai: false }))
    render(<ContentBackfill />)
    await screen.findByRole('button', { name: 'Translate (free)' })
    expect(screen.queryByRole('button', { name: /AI translate/ })).not.toBeInTheDocument()
  })

  it('queues wrong-script translations again and says how many', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ok(init?.method === 'POST' ? { ok: true, repaired: 3, store: store() } : data(10)))
    render(<ContentBackfill />)
    fireEvent.click(await screen.findByRole('button', { name: 'Fix wrong-script translations' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('3 translations are being redone.'))
    expect(JSON.parse(post()![1].body)).toEqual({ action: 'repair' })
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
