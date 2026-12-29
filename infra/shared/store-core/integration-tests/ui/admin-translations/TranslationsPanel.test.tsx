import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

let canWrite = true
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<object>()), useActionToast: () => toast }))
vi.mock('@/components/admin/translations/ContentBackfill', () => ({ default: () => <div data-testid="backfill" /> }))

import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'

const store = { pending: 2, failed: 1, ready: 5, monthInr: 12.5, paused: false, backfill: null }
const row = (over: Record<string, unknown> = {}) => ({
  field: 'name', locale: 'hi', text: 'हिंदी नाम', status: 'ready', origin: 'machine', engine: 'ai', translatedAt: null, model: null, lastError: null, sourceChanged: false, wrongScript: false, ...over,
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
  ai: true,
  price: { name: 0.2, description: 0.5 },
  related: [],
  store,
  ...over,
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })
const outcome = (over: Record<string, unknown> = {}) => ({ translated: 1, failed: 0, remaining: 0, chargedInr: 0, stoppedBy: 'empty', ...over })
const field = (name: string) => within(screen.getByRole('group', { name }))
const pick = (select: string, option: RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: select }))
  fireEvent.click(screen.getByRole('option', { name: option }))
}

describe('TranslationsPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  const sent = (method: string) => fetchMock.mock.calls.filter(c => c[1]?.method === method).map(c => JSON.parse(c[1].body))
  // GETs answer the panel; each POST takes the next outcome.
  const answer = (data: unknown, ...outcomes: unknown[]) =>
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ok(init?.method === 'POST' ? outcomes.shift() : data))

  beforeEach(() => {
    canWrite = true
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue(ok(panel()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows one muted line when the store has no second language', async () => {
    fetchMock.mockResolvedValue(ok(panel({ locales: { source: 'en', targets: [] } })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText(/Add another language in store settings/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('renders fields with status badges, who wrote them and the stripped source', async () => {
    fetchMock.mockResolvedValue(ok(panel({ rows: [row(), row({ field: 'description', status: 'failed', text: null, lastError: 'boom' })] })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText('Done')).toBeInTheDocument()
    expect(field('Name').getByText('AI translation')).toBeInTheDocument()
    expect(field('Description').getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Keeps cold')).toBeInTheDocument()
    expect(screen.getByDisplayValue('हिंदी नाम')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('Hindi')
    expect(screen.getByText(/2 translations in progress/)).toBeInTheDocument()
    expect(screen.getByText(/₹12.5 spent this month/)).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations?entity=product&id=p1')
  })

  it('maps pending, out of date and missing rows', async () => {
    fetchMock.mockResolvedValue(ok(panel({ rows: [row({ origin: 'human', engine: null, sourceChanged: true }), row({ field: 'description', status: 'pending', text: null })] })))
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByText('Out of date')).toBeInTheDocument()
    expect(field('Name').getByText('Written by your team')).toBeInTheDocument()
    expect(field('Description').getByText('Translating')).toBeInTheDocument()
    expect(screen.getByText(/The original changed after this was written/)).toBeInTheDocument()
    pick('Language', /Tamil/)
    expect(screen.getAllByText('Missing')).toHaveLength(2)
  })

  it('saves an edit with a PUT, and explains a wrong script', async () => {
    render(<TranslationsPanel entity="product" id="p1" />)
    const box = await screen.findByDisplayValue('हिंदी नाम')
    expect(field('Name').getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(box, { target: { value: 'पुराना' } })
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'nope', code: 'wrong_script' }) })
    fireEvent.click(field('Name').getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This text is not written in the Hindi script.'))
    await waitFor(() => expect(field('Name').getByRole('button', { name: 'Save' })).toBeEnabled())
    fireEvent.click(field('Name').getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Translation saved.'))
    expect(sent('PUT')[1]).toEqual({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'पुराना' })
  })

  it('translates a language free, or with AI at the price shown, and reports the charge', async () => {
    render(<TranslationsPanel entity="product" id="p1" />)
    expect(await screen.findByRole('button', { name: 'AI translate all (about ₹0.5)' })).toBeInTheDocument()
    answer(panel(), outcome())
    fireEvent.click(screen.getByRole('button', { name: 'Translate all' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Translated 1 text.'))
    expect(sent('POST')).toEqual([{ entity: 'product', id: 'p1', engine: 'free', locale: 'hi' }])

    answer(panel(), outcome({ remaining: 1, chargedInr: 0.3, stoppedBy: 'budget' }), outcome({ chargedInr: 0.2 }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI translate all (about ₹0.5)' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'AI translate all (about ₹0.5)' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Translated 2 texts. Charged ₹0.5.'))
    expect(sent('POST').slice(1)).toEqual([
      { entity: 'product', id: 'p1', engine: 'ai', locale: 'hi' },
      { entity: 'product', id: 'p1', engine: 'ai', locale: 'hi', resume: true },
    ])
  })

  it('says why a request stopped', async () => {
    render(<TranslationsPanel entity="product" id="p1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    answer(panel(), outcome({ translated: 0, stoppedBy: 'wallet' }))
    fireEvent.click(screen.getByRole('button', { name: 'Translate all' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Your wallet balance is too low for AI translation.'))
  })

  it('redoes one finished field, asking first when the words are the owner\'s', async () => {
    const mine = panel({ rows: [row(), row({ field: 'description', origin: 'human', engine: null, text: 'ठंडा' })] })
    answer(mine, outcome(), outcome())
    render(<TranslationsPanel entity="category" id="c1" />)
    await screen.findByDisplayValue('ठंडा')
    fireEvent.click(field('Name').getByRole('button', { name: 'Translate' }))
    await waitFor(() => expect(sent('POST')).toEqual([{ entity: 'category', id: 'c1', engine: 'free', locale: 'hi', fields: ['name'], force: true }]))

    await waitFor(() => expect(field('Description').getByRole('button', { name: 'AI translate (about ₹0.5)' })).toBeEnabled())
    fireEvent.click(field('Description').getByRole('button', { name: 'AI translate (about ₹0.5)' }))
    expect(screen.getByText('Replace your own text?')).toBeInTheDocument()
    expect(sent('POST')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(sent('POST')[1]).toEqual({ entity: 'category', id: 'c1', engine: 'ai', locale: 'hi', fields: ['description'], force: true }))
  })

  it('offers no AI without it in the plan, and no controls without the write scope', async () => {
    fetchMock.mockResolvedValue(ok(panel({ ai: false })))
    const first = render(<TranslationsPanel entity="product" id="p1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    expect(screen.queryByRole('button', { name: /AI translate/ })).not.toBeInTheDocument()
    first.unmount()
    canWrite = false
    render(<TranslationsPanel entity="product" id="p1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Translate all' })).not.toBeInTheDocument()
  })

  it('switches to a related record', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      ok(
        url.includes('product_faq')
          ? panel({ entity: 'product_faq', id: 'f1', fields: [{ field: 'question', policy: 'translate', kind: 'short', source: 'Dishwasher safe?' }], rows: [] })
          : panel({ related: [{ entity: 'product_faq', id: 'f1', label: 'Dishwasher safe?' }] })
      )
    )
    render(<TranslationsPanel entity="product" id="p1" />)
    await screen.findByDisplayValue('हिंदी नाम')
    pick('What to translate', /Dishwasher safe\?/)
    expect(await screen.findByRole('group', { name: 'Question' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/admin/translations?entity=product_faq&id=f1')
    expect(screen.getByRole('combobox', { name: 'What to translate' })).toHaveTextContent('Dishwasher safe?')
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
