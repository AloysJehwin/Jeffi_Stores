import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/translations/ContentBackfill', () => ({ default: () => <div data-testid="backfill" /> }))

import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'

const store = { pending: 2, failed: 1, ready: 5, monthInr: 12.5, paused: false, backfill: null }
const row = (over: Record<string, unknown> = {}) => ({
  field: 'name', locale: 'hi', text: 'हिंदी नाम', status: 'ready', origin: 'machine', translatedAt: null, model: null, lastError: null, sourceChanged: false, ...over,
})
const panel = (over: Record<string, unknown> = {}) => ({
  entity: 'product',
  id: 'p1',
  locales: { source: 'en', targets: ['hi', 'ta'] },
  fields: [
    { field: 'name', policy: 'translate', kind: 'short', source: 'Steel bottle' },
    { field: 'description', policy: 'translate', kind: 'html', source: '<p>Keeps <b>cold</b></p>' },
  ],
  rows: [row()],
  store,
  ...over,
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('TranslationsPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    canWrite = true
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue(ok(panel()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows one muted line when the store has no second language', async () => {
    fetchMock.mockResolvedValue(ok(panel({ locales: { source: 'en', targets: [] } })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText(/once the store offers a second language/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('renders fields with status badges and the stripped source', async () => {
    fetchMock.mockResolvedValue(ok(panel({ rows: [row(), row({ field: 'description', status: 'failed', text: null, lastError: 'boom' })] })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText('Machine translated')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Keeps cold')).toBeInTheDocument()
    expect(screen.getByDisplayValue('हिंदी नाम')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tamil' })).toBeInTheDocument()
    expect(screen.getByText(/2 translations in progress/)).toBeInTheDocument()
    expect(screen.getByText(/₹12.5 spent this month/)).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations?entity=product&id=p1')
  })

  it('maps pending, edited, stale and missing rows', async () => {
    fetchMock.mockResolvedValue(ok(panel({ rows: [row({ origin: 'human', sourceChanged: true }), row({ field: 'description', status: 'pending', text: null })] })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText('Edited')).toBeInTheDocument()
    expect(screen.getByText('Translating')).toBeInTheDocument()
    expect(screen.getByText(/The original changed after this was written/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tamil' }))
    expect(screen.getAllByText('Not translated')).toHaveLength(2)
  })

  it('saves an edit with a PUT', async () => {
    render(<TranslationsPanel entity="product" id="p1" />)
    const box = await screen.findByDisplayValue('हिंदी नाम')
    const block = box.closest('div')!
    expect(within(block).getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(box, { target: { value: 'नया नाम' } })
    fetchMock.mockResolvedValueOnce(ok({ ok: true }))
    fireEvent.click(within(block).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(put[0]).toBe('/api/admin/translations')
    expect(JSON.parse(put[1].body)).toEqual({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'नया नाम' })
  })

  it('re-translates one field and all fields with a POST', async () => {
    render(<TranslationsPanel entity="category" id="c1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    fetchMock.mockResolvedValueOnce(ok({ queued: 1 }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Re-translate' })[0])
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    expect(JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toEqual({ entity: 'category', id: 'c1', locale: 'hi', field: 'name' })
    fetchMock.mockClear()
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ok(init?.method === 'POST' ? { queued: 2 } : panel()))
    fireEvent.click(screen.getByRole('button', { name: 'Re-translate all' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    expect(JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toEqual({ entity: 'category', id: 'c1', locale: 'hi' })
  })

  it('hides the write controls without the write scope', async () => {
    canWrite = false
    render(<TranslationsPanel entity="product" id="p1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Re-translate all' })).not.toBeInTheDocument()
  })

  it('groups a page\'s fields under their block names and shows the header', async () => {
    fetchMock.mockResolvedValue(
      ok(
        panel({
          entity: 'site_page',
          id: '9',
          fields: [
            { field: 'title', policy: 'translate', kind: 'long', source: 'About', label: { group: 'page', part: 'pageTitle', n: null } },
            { field: 'b.f1.heading', policy: 'translate', kind: 'long', source: 'Questions', label: { group: 'faq', part: 'heading', n: null } },
            { field: 'b.f1.items.0.q', policy: 'translate', kind: 'long', source: 'Do you ship?', label: { group: 'faq', part: 'q', n: 1 } },
            { field: 'b.t1.heading', policy: 'translate', kind: 'long', source: 'Our story', label: { group: 'rich_text', part: 'heading', n: null } },
          ],
          rows: [],
        })
      )
    )
    render(<TranslationsPanel entity="site_page" id="9" title="Page translations" header={<p>picker</p>} />)
    expect(await screen.findByText('Questions and answers')).toBeInTheDocument()
    expect(screen.getAllByText('Questions and answers')).toHaveLength(1)
    expect(screen.getByText('Text')).toBeInTheDocument()
    expect(screen.getByText('Question 1')).toBeInTheDocument()
    expect(screen.getByText('picker')).toBeInTheDocument()
    expect(screen.getByText('Page translations')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations?entity=site_page&id=9')
  })

  it('says so when a record has no text', async () => {
    fetchMock.mockResolvedValue(ok(panel({ entity: 'store_text', id: 'storefront', fields: [], rows: [] })))
    render(<TranslationsPanel entity="store_text" id="storefront" />)
    expect(await screen.findByText('Nothing to translate yet.')).toBeInTheDocument()
  })

  it('opens the backfill inline', async () => {
    render(<TranslationsPanel entity="product" id="p1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Translate existing content' }))
    expect(screen.getByTestId('backfill')).toBeInTheDocument()
  })
})
