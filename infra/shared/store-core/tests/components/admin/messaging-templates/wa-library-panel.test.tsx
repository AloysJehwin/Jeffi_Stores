import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast, showConfirm: vi.fn() }) }))
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite }))

import WaLibraryPanel from '@/components/admin/messaging-templates/WaLibraryPanel'

const API = '/api/admin/messaging-templates/wa/library'
const LANGS = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur']

const item = (slug: string, over: Record<string, unknown> = {}) => ({
  slug, domain: 'orders', name: `Name of ${slug}`, use_case: `Use of ${slug}`, audience: 'customer', category: 'UTILITY', lang: 'en',
  body: 'Hi {{1}}, order {{2}} is ready', samples: { '1': 'Priya', '2': 'JS-1' }, button_type: 'url', buttons: ['Track order'], locales: LANGS, added: {}, ...over,
})
const page = (over: Record<string, unknown> = {}) => ({
  domains: [{ id: 'orders', count: 2 }], languages: LANGS, audiences: ['customer'], total: 2,
  items: [
    item('orders/ready'),
    item('orders/late', { added: { en: { state: 'approved' }, hi: { state: 'queued', held: 'account_full' }, ta: { state: 'rejected', reason: 'Bad sample' }, te: { state: 'pending' } } }),
  ],
  account: { provider: 'meta', meta_number: true, queued: 0, held: 0, hourly_limit: 90 },
  ...over,
})

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const gets = () => fetchMock.mock.calls.filter(c => !c[1]?.method).map(c => new URL(String(c[0]), 'http://x').searchParams)

beforeEach(() => {
  scopes.canWrite = true
  fetchMock.mockImplementation((_u: string, init?: RequestInit) => (init?.method === 'POST' ? json({ installed: 2, queued: 2, skipped: [] }) : json(page())))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('WaLibraryPanel', () => {
  it('lists the templates the API returns, with the body and buttons', async () => {
    render(<WaLibraryPanel api={API} />)
    expect(await screen.findByText('Name of orders/ready')).toBeTruthy()
    expect(screen.getByText('Name of orders/late')).toBeTruthy()
    expect(screen.getAllByText('Track order')).toHaveLength(2)
    expect(gets()[0].get('limit')).toBe('25')
    expect(gets()[0].get('lang')).toBe('en')
  })

  it('shows a chip per added language, tinted by state, with the reject reason as its hover text', async () => {
    render(<WaLibraryPanel api={API} />)
    await screen.findByText('Name of orders/late')
    expect(screen.getByText('EN Approved').className).toContain('green')
    expect(screen.getByText('HI Account full').className).toContain('amber')
    expect(screen.getByText('TE In review').className).toContain('amber')
    const rejected = screen.getByText('TA Rejected')
    expect(rejected.className).toContain('red')
    expect(rejected.getAttribute('title')).toBe('Bad sample')
  })

  it('Add posts the picked templates with the chosen languages, then reloads and clears the selection', async () => {
    const onChanged = vi.fn()
    render(<WaLibraryPanel api={API} onChanged={onChanged} />)
    fireEvent.click(await screen.findByLabelText('Select Name of orders/ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Hindi' }))
    expect(screen.getByText(/1 template/).textContent).toContain('2 languages')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(post[0]).toBe(API)
    expect(JSON.parse(post[1].body)).toEqual({ templates: [{ slug: 'orders/ready', locales: ['en', 'hi'] }] })
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('2 template copies'), 'success')
    expect(gets().length).toBeGreaterThan(1)
    expect((screen.getByLabelText('Select Name of orders/ready') as HTMLInputElement).checked).toBe(false)
  })

  it('hides Add and Remove from queue without templates:write', async () => {
    scopes.canWrite = false
    render(<WaLibraryPanel api={API} />)
    fireEvent.click(await screen.findByLabelText('Select Name of orders/late'))
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove from queue' })).toBeNull()
  })

  it('offers Remove from queue only when a selected template has a queued copy, and sends DELETE for those copies', async () => {
    fetchMock.mockImplementation((_u: string, init?: RequestInit) => (init?.method === 'DELETE' ? json({ removed: 1 }) : json(page())))
    render(<WaLibraryPanel api={API} />)
    fireEvent.click(await screen.findByLabelText('Select Name of orders/ready'))
    expect(screen.queryByRole('button', { name: 'Remove from queue' })).toBeNull()
    fireEvent.click(screen.getByLabelText('Select Name of orders/late'))
    fireEvent.click(screen.getByRole('button', { name: 'Remove from queue' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(true))
    const del = fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')!
    // Only queued copies, whatever languages are chosen to add.
    expect(JSON.parse(del[1].body)).toEqual({ templates: [{ slug: 'orders/late', locales: ['hi'] }] })
  })

  it('filters go into the GET query and start again at the first page', async () => {
    render(<WaLibraryPanel api={API} />)
    await screen.findByText('Name of orders/ready')
    fireEvent.click(screen.getByRole('button', { name: 'Added only' }))
    await waitFor(() => expect(gets().some(p => p.get('added') === '1')).toBe(true))
    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }))
    fireEvent.click(screen.getByRole('option', { name: 'Marketing' }))
    await waitFor(() => expect(gets().some(p => p.get('category') === 'MARKETING')).toBe(true))
    fireEvent.change(screen.getByLabelText('Search templates'), { target: { value: 'refund' } })
    await waitFor(() => expect(gets().some(p => p.get('q') === 'refund')).toBe(true))
    expect(gets().every(p => p.get('offset') === '0')).toBe(true)
  })

  it('says added templates wait when the store has no Meta number of its own', async () => {
    fetchMock.mockImplementation(() => json(page({ account: { provider: null, meta_number: false, queued: 3, held: 1, hourly_limit: 90 } })))
    render(<WaLibraryPanel api={API} note={<span>Platform note</span>} />)
    expect(await screen.findByText(/wait in the queue/)).toBeTruthy()
    expect(screen.getByText('3 templates waiting to be sent')).toBeTruthy()
    expect(screen.getByText('Platform note')).toBeTruthy()
  })

  it('hides the no-number notice when a Meta number is connected', async () => {
    render(<WaLibraryPanel api={API} />)
    await screen.findByText('Name of orders/ready')
    expect(screen.queryByText(/wait in the queue/)).toBeNull()
  })

  it('shows an error with a retry when the list does not load', async () => {
    fetchMock.mockImplementationOnce(() => json({ error: 'x' }, 500))
    render(<WaLibraryPanel api={API} />)
    fireEvent.click(await screen.findByText('Try again'))
    expect(await screen.findByText('Name of orders/ready')).toBeTruthy()
  })
})
