import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/suppliers/s1/edit',
  useSearchParams: () => sp,
}))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import AddProductsDialog from '@admin/app/(admin)/admin/suppliers/[id]/_components/AddProductsDialog'

const api = '/api/admin/suppliers/s1/products'
const json = (ok: boolean, body: unknown = {}, status = ok ? 200 : 500) => ({ ok, status, json: async () => body })
const fetchMock = vi.fn()
const bolt = (i: number) => ({
  product_id: `p${i}`, variant_id: null, sub_variant_id: null, product_name: `Bolt ${i}`, variant_name: null, sub_variant_name: null, sku: null,
  image_url: null, listed: false,
})
let count: number
let more: number
let refuseFrom: number
let posts: unknown[][]

/** The store's products as the pick list serves them: pages, all that match, and adding a part at a time. */
function route(url: string, init?: any) {
  const u = new URL(url, 'http://localhost')
  if (u.pathname === '/api/admin/filters/products/fields') return json(true, { fields: [{ name: 'in_stock', label: 'In stock', type: 'boolean', section: 'Stock' }] })
  if (u.pathname !== api) return json(true)
  if (init?.method === 'POST') {
    const { items } = JSON.parse(init.body)
    posts.push(items)
    return posts.length >= refuseFrom ? json(false, { error: 'Not now' }) : json(true, { success: true, added: items.length })
  }
  const all = Array.from({ length: count }, (_, i) => bolt(i + 1))
  if (u.searchParams.get('keys')) return json(true, { leaves: all.map(({ product_id, variant_id, sub_variant_id }) => ({ product_id, variant_id, sub_variant_id })), more })
  const page = Number(u.searchParams.get('page'))
  const limit = Number(u.searchParams.get('limit'))
  return json(true, { rows: all.slice((page - 1) * limit, page * limit), total: count, free: count })
}
const asked = () => fetchMock.mock.calls.map(c => String(c[0])).filter(u => u.startsWith(`${api}?`))
const lastAsked = () => new URL(asked().at(-1)!, 'http://localhost').searchParams

describe('AddProductsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    count = 45
    more = 0
    refuseFrom = Infinity
    posts = []
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => route(url, init))
    vi.stubGlobal('fetch', fetchMock)
  })

  it("asks with the product list's search, filters and sort, and loads more on the way down", async () => {
    render(asAdmin(<AddProductsDialog supplierId="s1" onClose={vi.fn()} onAdded={vi.fn()} />))
    expect(await screen.findByText('Bolt 30')).toBeInTheDocument()
    expect(screen.queryByText('Bolt 31')).not.toBeInTheDocument()
    expect(asked()).toEqual([`${api}?pick=1&page=1&limit=30`])
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Bolt 45')).toBeInTheDocument()
    expect(asked().at(-1)).toBe(`${api}?pick=1&page=2&limit=30`)

    fireEvent.change(screen.getByLabelText('Search by name, brand or SKU'), { target: { value: ' bolt ' } })
    await waitFor(() => expect(lastAsked().get('q')).toBe('bolt'))

    fireEvent.click(screen.getByRole('combobox', { name: 'Sort by' }))
    fireEvent.click(screen.getByRole('option', { name: 'Sort: Price' }))
    await waitFor(() => expect(lastAsked().get('sort')).toBe('price'))
    expect(lastAsked().get('dir')).toMatch(/^(asc|desc)$/)

    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('button', { name: /Stock/ }))
    fireEvent.click(within(screen.getByText('In stock').parentElement!).getByRole('button'))
    fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }))
    await waitFor(() => expect(lastAsked().get('in_stock')).toBe('true'))
    expect(lastAsked().get('q')).toBe('bolt')
    expect(lastAsked().get('sort')).toBe('price')
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument()
  })

  it('selects all that match and adds them a part at a time, keeping the rest ticked when a part is refused', async () => {
    count = 1200
    more = 7
    refuseFrom = 3
    const onAdded = vi.fn()
    render(asAdmin(<AddProductsDialog supplierId="s1" onClose={vi.fn()} onAdded={onAdded} />))
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bolt 1$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select all 1,200 that can be added' }))
    expect(await screen.findByText('All 1,200 that can be added are selected')).toBeInTheDocument()
    expect(lastAsked().get('keys')).toBe('1')
    expect(screen.getByText('Only the first 1,200 are selected. Add them, then select the rest.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Add 1,200 products' }))
    expect(await screen.findByText('Stopped after 1,000 of 1,200: Not now')).toBeInTheDocument()
    expect(screen.getByText('1,000 products added to the list')).toBeInTheDocument()
    expect(posts.map(p => p.length)).toEqual([500, 500, 200])
    expect(posts[2][0]).toEqual({ product_id: 'p1001', variant_id: null, sub_variant_id: null })
    expect(onAdded).toHaveBeenCalledWith(1000, false)
    expect(screen.getByRole('button', { name: 'Add 200 products' })).toBeEnabled()
    expect(screen.queryByText(/Only the first/)).not.toBeInTheDocument()

    refuseFrom = Infinity
    fireEvent.click(screen.getByRole('button', { name: 'Add 200 products' }))
    await waitFor(() => expect(onAdded).toHaveBeenLastCalledWith(200))
    expect(posts.at(-1)).toHaveLength(200)
    expect(showToast).toHaveBeenLastCalledWith('200 products added to the list', 'success')
  })
})
