import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/suppliers/s1/edit',
  useSearchParams: () => new URLSearchParams('tab=products'),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

import CatalogueLinkDialog, { type CatalogueLink } from '@admin/app/(admin)/admin/suppliers/[id]/_components/CatalogueLinkDialog'
import SupplierProductsTab from '@admin/app/(admin)/admin/suppliers/[id]/_components/SupplierProductsTab'

const API = '/api/admin/suppliers/s1/products'
const item = (i: number, name: string, over: Record<string, unknown> = {}): any => ({
  product_id: `p${i}`, variant_id: null, sub_variant_id: null, product_name: name, variant_name: null, sub_variant_name: null, sku: `N-${i}`, supplier_sku: null,
  image_url: null, live: true, origin: 'added', last_bought_price: null, last_bought_on: null, ...over,
})
const json = (ok: boolean, body: unknown = {}) => ({ ok, status: ok ? 200 : 400, json: async () => body })
const leafKey = (l: any) => `${l.product_id}:${l.sub_variant_id || l.variant_id || ''}`
let onList: any[]
/** Parts the server takes before it refuses the next. */
let takes: number
const fetchMock = vi.fn()

/** The supplier's products: pages of ten, a search by name, the keys of all that match, and taking parts off. */
function route(url: string, init?: any) {
  const u = new URL(url, 'http://localhost')
  if (u.pathname !== API) return json(true)
  if (init?.method === 'DELETE') {
    onList = onList.filter(p => p.product_id !== u.searchParams.get('product_id'))
    return json(true, { success: true })
  }
  if (init?.method === 'POST') {
    if (takes-- <= 0) return json(false, { error: 'Not now' })
    const gone = new Set(JSON.parse(init.body).remove.map(leafKey))
    const before = onList.length
    onList = onList.filter(p => !gone.has(leafKey(p)))
    const removed = before - onList.length
    return json(true, { success: true, removed, missing: gone.size - removed })
  }
  const q = (u.searchParams.get('q') ?? '').toLowerCase()
  const all = onList.filter(p => p.product_name.toLowerCase().includes(q))
  if (u.searchParams.get('keys')) return json(true, { leaves: all.map(p => ({ product_id: p.product_id, variant_id: p.sub_variant_id ? null : p.variant_id, sub_variant_id: p.sub_variant_id })), more: 0 })
  const page = Number(u.searchParams.get('page'))
  return json(true, { rows: all.slice((page - 1) * 10, page * 10), total: all.length, days: 30 })
}

const row = (name: string) => screen.findByRole('row', { name: new RegExp(`${name}\\b`) })
const tick = async (name: string) => fireEvent.click(within(await row(name)).getByRole('checkbox', { name: 'Select row' }))
const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').map(c => JSON.parse(c[1].body))
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.clearAllMocks()
  takes = Infinity
  confirm.mockResolvedValue(true)
  fetchMock.mockImplementation(async (url: string, init?: any) => route(url, init))
  vi.stubGlobal('fetch', fetchMock)
})

describe('the price window of one product', () => {
  const link = (over: Partial<CatalogueLink> = {}): CatalogueLink => ({
    id: 'c1', product_id: 'p1', product_name: 'Grinder', variant_id: null, variant_name: null, sub_variant_id: null, sub_variant_name: null, sku: 'G-1', supplier_sku: null,
    unit_cost: 1920, list_price: 3200, discount_pct: 40, gst: 18, sell_price: 2500, gst_inclusive: false, purchase_unit: null, purchase_unit_factor: 1, moq: null,
    lead_time_days: null, is_preferred: true, notes: null, stock: 4, effective_date: null, ...over,
  })
  const open = (l: CatalogueLink) => render(asAdmin(<CatalogueLinkDialog supplierId="s1" link={l} open onClose={() => {}} onSaved={() => {}} />))

  it('says what the product earns at its selling price, and follows the discount', () => {
    open(link())
    const earns = () => screen.getByText('Profit at your selling price').closest('div')!.textContent
    expect(earns()).toMatch(/580\.00.*23\.2%/)
    fireEvent.change(screen.getByLabelText(/Discount/), { target: { value: '50' } })
    expect(earns()).toMatch(/900\.00.*36%/)
  })

  it('leaves that line out while the product has no selling price', () => {
    open(link({ sell_price: null }))
    expect(screen.getByText('With 18% GST')).toBeInTheDocument()
    expect(screen.queryByText('Profit at your selling price')).not.toBeInTheDocument()
  })
})

describe("the supplier's products, many at once", () => {
  it('takes the ticked products off after a yes, and a product taken off by itself is no longer ticked', async () => {
    onList = ['Drill', 'Saw', 'Glue', 'Tape'].map((name, i) => item(i, name, i === 1 ? { variant_id: 'v8', variant_name: 'M8' } : {}))
    const onCount = vi.fn()
    render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={onCount} />))
    for (const name of ['Drill', 'Saw', 'Glue']) await tick(name)
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Select all 4 on the list' })).toBeInTheDocument()

    fireEvent.click(within(await row('Glue')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(-1))
    expect(await screen.findByText('2 selected')).toBeInTheDocument()

    confirm.mockResolvedValueOnce(false)
    press('Take off the list')
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Take 2 products off the list?', confirmLabel: 'Remove', variant: 'danger' })))
    expect(posts()).toEqual([])
    press('Take off the list')
    expect(await screen.findByText('2 products taken off the list.')).toBeInTheDocument()
    expect(posts()).toEqual([
      {
        remove: [
          { product_id: 'p0', variant_id: null, sub_variant_id: null },
          { product_id: 'p1', variant_id: 'v8', sub_variant_id: null },
        ],
      },
    ])
    expect(onCount).toHaveBeenLastCalledWith(-2)
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('row', { name: /Drill/ })).not.toBeInTheDocument())
    expect(await row('Tape')).toBeInTheDocument()
  })

  it('takes all that match the search off, a hundred at a time, and stops where one is refused', async () => {
    onList = [...Array.from({ length: 10 }, (_, i) => item(i, `Nut ${i}`)), ...Array.from({ length: 220 }, (_, i) => item(10 + i, `Bolt ${10 + i}`))]
    takes = 2
    const onCount = vi.fn()
    render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={onCount} />))
    await row('Nut 0')
    fireEvent.change(screen.getByLabelText('Search product, SKU or supplier code'), { target: { value: 'bolt' } })
    await tick('Bolt 10')
    press('Select all 220 that match the search')
    expect(screen.getByText('All 220 that match the search are selected')).toBeInTheDocument()
    press('Take off the list')
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Take 220 products off the list?' })))
    expect(await screen.findByText('200 products taken off the list.')).toBeInTheDocument()
    expect(screen.getByText('Stopped after 200 of 220: Not now')).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(c => c[0])).toContain(`${API}?keys=1&q=bolt`)
    expect(posts().map(b => b.remove.length)).toEqual([100, 100, 20])
    expect(onCount).toHaveBeenCalledWith(-200)
    // The nuts were never part of it, and the bolts still on the list stay chosen.
    expect(onList.filter(p => p.product_name.startsWith('Nut'))).toHaveLength(10)
    expect(await screen.findByText('All 20 that match the search are selected')).toBeInTheDocument()
  })

  it('keeps the ticks of what a refusal left on the list', async () => {
    onList = ['Drill', 'Saw', 'Glue'].map((name, i) => item(i, name))
    takes = 0
    render(asAdmin(<SupplierProductsTab supplierId="s1" canWrite onCount={vi.fn()} />))
    for (const name of ['Drill', 'Saw']) await tick(name)
    press('Take off the list')
    expect(await screen.findByText('Stopped after 0 of 2: Not now')).toBeInTheDocument()
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    expect(within(await row('Drill')).getByRole('checkbox', { name: 'Select row' })).toBeChecked()
  })

  it('offers no ticks to somebody who may only look', async () => {
    onList = [item(0, 'Drill')]
    render(asMember(<SupplierProductsTab supplierId="s1" canWrite={false} onCount={vi.fn()} />, ['inventory:read']))
    expect(await row('Drill')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Take off the list' })).not.toBeInTheDocument()
  })
})
