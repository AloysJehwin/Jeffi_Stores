import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import ProductPicker, { ProductSearchBox, matchKey } from '@/components/admin/whatsapp/app/thread/ProductPicker'
import type { CatalogMatch } from '@/lib/support/inbox-types'

const P = (id: string, name: string, price: number, variantId: string | null = null): CatalogMatch => ({ productId: id, variantId, name, sku: null, price, mrp: null, stockStatus: 'in_stock', stockQty: 8, unit: null, imageUrl: null, url: null, score: 1 })
const HOOK = P('p1', 'Brass Hook', 120)
const NAIL = P('p2', 'Steel Nail 2in', 80, 'v2')

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('/products?q=')) return json({ products: [HOOK, NAIL] })
    if (init?.method === 'POST') return json({ messages: [{ id: 'm1' }] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('ProductPicker', () => {
  it('searches as you type, multi-selects with chips and posts the items', async () => {
    const onSent = vi.fn()
    const onClose = vi.fn()
    render(<ProductPicker chatId="s1" windowOpen onClose={onClose} onSent={onSent} />)
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'ha' } })
    expect(await screen.findByText('Brass Hook')).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/whatsapp/products?q=ha')
    expect(screen.getByText('₹120')).toBeTruthy()
    fireEvent.click(screen.getByText('Brass Hook'))
    fireEvent.click(screen.getByText('Steel Nail 2in'))
    expect(screen.getByLabelText('Remove Brass Hook')).toBeTruthy()
    fireEvent.click(screen.getByText('Send 2'))
    await waitFor(() => expect(onSent).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(post[0]).toBe('/api/admin/whatsapp/chats/s1/products')
    expect(JSON.parse(post[1].body)).toEqual({ items: [{ productId: 'p1', variantId: null }, { productId: 'p2', variantId: 'v2' }] })
    expect(onClose).toHaveBeenCalled()
  })

  it('shows the AI suggestions first as Suggested', () => {
    render(<ProductPicker chatId="s1" windowOpen suggested={[HOOK, HOOK]} onClose={vi.fn()} onSent={vi.fn()} />)
    expect(screen.getByText('Suggested')).toBeTruthy()
    expect(screen.getAllByText('Brass Hook')).toHaveLength(1)
  })

  it('explains the closed window on a 409 and offers a template', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ error: 'closed', code: 'window_closed' }, 409) : json({ products: [] })))
    const onUseTemplate = vi.fn()
    render(<ProductPicker chatId="s1" windowOpen suggested={[HOOK]} onClose={vi.fn()} onSent={vi.fn()} onUseTemplate={onUseTemplate} />)
    fireEvent.click(screen.getByText('Brass Hook'))
    fireEvent.click(screen.getByText('Send 1'))
    expect(await screen.findByText(/24-hour window is closed/)).toBeTruthy()
    fireEvent.click(screen.getByText('Send a template'))
    expect(onUseTemplate).toHaveBeenCalled()
  })

  it('ProductSearchBox picks from an attached dropdown', async () => {
    const onPick = vi.fn()
    render(<ProductSearchBox onPick={onPick} />)
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'nail' } })
    fireEvent.click(await screen.findByText('Steel Nail 2in'))
    expect(onPick).toHaveBeenCalledWith(NAIL)
    expect(matchKey(NAIL)).toBe('p2:v2')
  })
})
