import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const canWrite = vi.hoisted(() => ({ value: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite.value }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import ProductPicker, { ProductSearchBox, matchKey } from '@/components/admin/whatsapp/app/thread/ProductPicker'
import { variantMatch } from '@/components/admin/whatsapp/app/thread/picker/types'
import type { CatalogMatch } from '@/lib/support/inbox-types'

const P = (id: string, name: string, price: number, variantId: string | null = null): CatalogMatch => ({ productId: id, variantId, name, sku: null, price, mrp: null, stockStatus: 'in_stock', stockQty: 8, unit: null, imageUrl: null, url: null, score: 1 })
const HOOK = P('p1', 'Brass Hook', 120)
const NAIL = P('p2', 'Steel Nail 2in', 80, 'v2')

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('/products?q=')) return json({ products: [HOOK, NAIL] })
    if (url.endsWith('/links')) return json(init?.method === 'POST' ? { message: { id: 'ml' } } : { links: [] })
    if (url.includes('/links?q=')) return json({ links: [] })
    if (url.endsWith('/brochure')) return json({ message: { id: 'mb' } })
    if (init?.method === 'POST') return json({ messages: [{ id: 'm1' }] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  canWrite.value = true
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
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/admin/whatsapp/products?q=ha')).toBe(true)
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

  it('shows the price the message will say', async () => {
    fetchMock.mockImplementation(() => json({ products: [{ ...HOOK, asked: { price: 1200, pack: 'box' } }, { ...NAIL, asked: { price: 60, varies: true } }], pending: [] }))
    render(<ProductPicker chatId="s1" windowOpen onClose={vi.fn()} onSent={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'ha' } })
    expect(await screen.findByText('₹1,200 / box')).toBeTruthy()
    expect(screen.getByText('From ₹60')).toBeTruthy()
    // An option has a price of its own.
    expect(variantMatch({ ...HOOK, asked: { price: 60, varies: true } }, { variantId: 'v1', name: '2 in', sku: null, price: 95, inStock: true })).toMatchObject({ price: 95, asked: undefined })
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

  it('sends the picked products as a brochure PDF', async () => {
    const onSent = vi.fn()
    render(<ProductPicker chatId="s1" windowOpen suggested={[HOOK, NAIL]} onClose={vi.fn()} onSent={onSent} />)
    fireEvent.click(screen.getByText('Brass Hook'))
    fireEvent.click(screen.getByText('Steel Nail 2in'))
    fireEvent.click(screen.getByLabelText('Prices in PDF'))
    fireEvent.click(screen.getByText('Send as brochure PDF'))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith([{ id: 'mb' }]))
    const post = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/brochure'))!
    expect(post[0]).toBe('/api/admin/whatsapp/chats/s1/brochure')
    expect(JSON.parse(post[1].body)).toEqual({ productIds: ['p1', 'p2'], showPrices: false })
  })

  it('a brochure on a closed window shows the closed state', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'POST' ? json({ error: 'closed', code: 'window_closed' }, 409) : json({ pending: [] })))
    render(<ProductPicker chatId="s1" windowOpen suggested={[HOOK]} onClose={vi.fn()} onSent={vi.fn()} />)
    fireEvent.click(screen.getByText('Brass Hook'))
    fireEvent.click(screen.getByText('Send as brochure PDF'))
    expect(await screen.findByText(/24-hour window is closed/)).toBeTruthy()
  })

  it('shows stock and variants, picks an in-stock variant and registers a notify for an out-of-stock one', async () => {
    const OUT = { ...P('p3', 'Brass Hinge', 60), inStock: false }
    const WITH_V = { ...P('p4', 'Wall Hook', 90), inStock: true, variants: [{ variantId: 'v1', name: '2 in', sku: 'W2', price: 95, asked: { price: 950, pack: 'box' }, inStock: true }, { variantId: 'v2', name: '4 in', sku: 'W4', price: 140, inStock: false }] }
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/products?q=')) return json({ products: [OUT, WITH_V] })
      if (url.endsWith('/stock-alerts')) return json(init?.method === 'POST' ? { registered: [{}], email: true } : { pending: [] })
      return json({})
    })
    render(<ProductPicker chatId="s1" windowOpen onClose={vi.fn()} onSent={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'hi' } })
    expect(await screen.findByText('Brass Hinge')).toBeTruthy()
    expect(screen.getAllByText('Out of stock').length).toBeGreaterThan(0)
    expect(screen.getByText(/₹950 \/ box/)).toBeTruthy()
    fireEvent.click(screen.getByText('2 in'))
    expect(screen.getByLabelText('Remove Wall Hook (2 in)')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Notify when Wall Hook (4 in) is back in stock'))
    await waitFor(() => expect(screen.getByText('Will be told')).toBeTruthy())
    const post = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/stock-alerts') && i?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ items: [{ productId: 'p4', variantId: 'v2' }] })
    fireEvent.click(screen.getByLabelText('Notify when Brass Hinge is back in stock'))
    await waitFor(() => expect(screen.getAllByText('Will be told')).toHaveLength(2))
  })

  it('Links tab lists offers and collections and sends one as a link', async () => {
    const onSent = vi.fn()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/links') && init?.method === 'POST') return json({ message: { id: 'ml' } })
      if (url.includes('/links')) return json({ links: [{ kind: 'offer', id: 'o1', title: 'Diwali Sale', subtitle: 'Up to 20% off' }, { kind: 'collection', id: 'c1', title: 'Hand Tools', subtitle: null }] })
      return json({ pending: [] })
    })
    render(<ProductPicker chatId="s1" windowOpen onClose={vi.fn()} onSent={onSent} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }))
    expect(await screen.findByText('Diwali Sale')).toBeTruthy()
    expect(screen.getByText('Collection')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Send link to Diwali Sale'))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith([{ id: 'ml' }]))
    const post = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/links') && i?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ kind: 'offer', id: 'o1' })
  })

  it('a link on a closed window shows the closed state', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/links') && init?.method === 'POST') return json({ error: 'closed', code: 'window_closed' }, 409)
      if (url.includes('/links')) return json({ links: [{ kind: 'offer', id: 'o1', title: 'Diwali Sale', subtitle: null }] })
      return json({ pending: [] })
    })
    render(<ProductPicker chatId="s1" windowOpen onClose={vi.fn()} onSent={vi.fn()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }))
    fireEvent.click(await screen.findByLabelText('Send link to Diwali Sale'))
    expect(await screen.findByText(/24-hour window is closed/)).toBeTruthy()
  })

  it('read-only viewers get no send or notify buttons', async () => {
    canWrite.value = false
    const OUT = { ...P('p3', 'Brass Hinge', 60), inStock: false }
    fetchMock.mockImplementation((url: string) => (url.includes('/products?q=') ? json({ products: [OUT] }) : json({ pending: [], links: [{ kind: 'offer', id: 'o1', title: 'Diwali Sale', subtitle: null }] })))
    render(<ProductPicker chatId="s1" windowOpen onClose={vi.fn()} onSent={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'hi' } })
    await screen.findByText('Brass Hinge')
    expect(screen.queryByText('Send as brochure PDF')).toBeNull()
    expect(screen.queryByLabelText(/Notify when/)).toBeNull()
    expect(screen.getByText('You have read-only access.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }))
    await screen.findByText('Diwali Sale')
    expect(screen.queryByLabelText('Send link to Diwali Sale')).toBeNull()
  })
})
