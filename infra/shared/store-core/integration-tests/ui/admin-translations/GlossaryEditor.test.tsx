import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
vi.mock('@/components/admin/translations/ContentBackfill', () => ({ default: () => null }))

import GlossaryEditor from '@/components/admin/translations/GlossaryEditor'

const term = (id: string, text: string, translations: Record<string, unknown> = {}) => ({ id, text, translations, priceInr: 0.05 })
const page = (over: Record<string, unknown> = {}) => ({
  locales: { source: 'en', targets: ['hi', 'ta'] },
  terms: [
    term('stainless steel', 'Stainless Steel', { hi: { text: 'स्टेनलेस स्टील', status: 'ready', origin: 'machine' } }),
    term('matte', 'Matte', { hi: { text: 'मैट', status: 'ready', origin: 'human' } }),
    term('blue', 'Blue'),
  ],
  total: 3,
  ai: true,
  page: 1,
  pageSize: 50,
  ...over,
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })
const rowOf = (text: string) => screen.getByText(text).closest('li')!

describe('GlossaryEditor', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    canWrite = true
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue(ok(page()))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists the terms with their translation and status in the first language', async () => {
    render(<GlossaryEditor />)
    expect(await screen.findByDisplayValue('स्टेनलेस स्टील')).toBeInTheDocument()
    expect(within(rowOf('Stainless Steel')).getByText('Done')).toBeInTheDocument()
    expect(within(rowOf('Matte')).getByText('Done')).toBeInTheDocument()
    expect(within(rowOf('Blue')).getByText('Missing')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/translations/glossary?q=&filter=all&page=1')
  })

  it('approves a machine translation as the owner\'s own', async () => {
    render(<GlossaryEditor />)
    await screen.findByDisplayValue('स्टेनलेस स्टील')
    fetchMock.mockResolvedValueOnce(ok({ ok: true }))
    fireEvent.click(within(rowOf('Stainless Steel')).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')!
    expect(put[0]).toBe('/api/admin/translations')
    expect(JSON.parse(put[1].body)).toEqual({ entity: 'catalog_term', id: 'stainless steel', field: 'text', locale: 'hi', text: 'स्टेनलेस स्टील' })
  })

  it('saves an edit and translates one term, free or with AI', async () => {
    render(<GlossaryEditor />)
    await screen.findByDisplayValue('स्टेनलेस स्टील')
    const row = rowOf('Blue')
    expect(within(row).getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: 'नीला' } })
    fetchMock.mockResolvedValueOnce(ok({ ok: true }))
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PUT')).toBe(true))
    expect(JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')![1].body)).toMatchObject({ id: 'blue', text: 'नीला', locale: 'hi' })
    fetchMock.mockClear()
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => ok(init?.method === 'POST' ? { translated: 1, failed: 0, remaining: 0, chargedInr: 0, stoppedBy: 'empty' } : page()))
    const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').map(c => JSON.parse(c[1].body))
    await waitFor(() => expect(within(rowOf('Matte')).getByRole('button', { name: 'Translate' })).toBeEnabled())
    fireEvent.click(within(rowOf('Matte')).getByRole('button', { name: 'Translate' }))
    expect(posts()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(posts()).toEqual([{ entity: 'catalog_term', id: 'matte', engine: 'free', fields: ['text'], locale: 'hi', force: true }]))
    await waitFor(() => expect(within(rowOf('Blue')).getByRole('button', { name: 'AI translate (about ₹0.05)' })).toBeEnabled())
    fireEvent.click(within(rowOf('Blue')).getByRole('button', { name: 'AI translate (about ₹0.05)' }))
    await waitFor(() => expect(posts()[1]).toEqual({ entity: 'catalog_term', id: 'blue', engine: 'ai', fields: ['text'], locale: 'hi' }))
  })

  it('reloads for another language and filter', async () => {
    render(<GlossaryEditor />)
    await screen.findByDisplayValue('स्टेनलेस स्टील')
    fireEvent.click(screen.getByRole('combobox', { name: 'Language' }))
    fireEvent.click(screen.getByRole('option', { name: 'Tamil' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('locale=ta'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'To review' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('filter=review'))).toBe(true))
  })

  it('hides the write controls without products:write', async () => {
    canWrite = false
    render(<GlossaryEditor />)
    await screen.findByDisplayValue('स्टेनलेस स्टील')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('says so when the store has one language or no terms yet', async () => {
    fetchMock.mockResolvedValue(ok(page({ terms: [], total: 0 })))
    const { unmount } = render(<GlossaryEditor />)
    expect(await screen.findByText(/collected from live products/)).toBeInTheDocument()
    unmount()
    fetchMock.mockResolvedValue(ok(page({ locales: { source: 'en', targets: [] }, terms: [] })))
    render(<GlossaryEditor />)
    expect(await screen.findByText(/Add another language in store settings/)).toBeInTheDocument()
  })
})
