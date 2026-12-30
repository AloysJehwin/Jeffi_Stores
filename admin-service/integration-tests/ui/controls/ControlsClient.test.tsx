import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const push = vi.fn()
let sp = new URLSearchParams('category_id=c1')
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => '/admin/controls', useSearchParams: () => sp }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
const confirm = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
const cfg = vi.hoisted(() => ({ region: undefined as undefined | Record<string, unknown> }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: cfg.region }) }
})
const panel = vi.hoisted(() => ({ fields: [] as any[], filters: [] as any[] }))
vi.mock('@admin/app/(admin)/admin/products/_components/ProductsAdvancedFilters', () => ({
  default: ({ fields, toolbar }: any) => {
    panel.fields = fields
    panel.filters = toolbar.filters
    return <div>advanced-filters</div>
  },
}))
vi.mock('@admin/app/(admin)/admin/controls/_components/ControlsLoadingParts', () => ({
  HistoryRowsSkeleton: () => <div>history-skeleton</div>,
  ProductRowsSkeleton: () => <div>products-skeleton</div>,
}))
vi.mock('@/components/admin/ai/AiMediaButton', () => ({ default: () => null }))
vi.mock('@/components/admin/GalleryPicker', () => ({
  default: ({ onConfirm }: any) => (
    <button onClick={() => onConfirm([{ id: 'g1', thumbnail_url: null, image_url: 'https://cdn.test/g1.jpg', file_name: 'g1.jpg', custom_name: 'Hero shot' }])}>pick-gallery</button>
  ),
}))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, placeholder }: any) => (
    <select aria-label={placeholder ?? `select-${value}`} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">--</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import ControlsClient from '@admin/app/(admin)/admin/controls/ControlsClient'
import { defaultsForCountry } from '@/lib/region/store-region'
import { regionFields } from '@/lib/filters/region'

const product = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'Hammer Drill', sku: 'HD-1', has_variants: false, mrp_ex_gst: '1000', mrp: '1180', price_ex_gst: '900', base_price: '1062',
  discount_pct: '10', gst_percentage: '18', grade: '8.8', condition: 'new', target_gender: null, shipping_class: 'standard', tax_class: 'standard',
  hsn_code: null, handling_days: 0, warranty_months: null, is_featured: false, is_searchable: true, is_active: true,
  brand_name: 'Bosch', category_name: 'Power Tools', variant_mrp_min: null, variant_mrp_max: null, ...over,
})
const products = [product(), product({ id: 'p2', name: 'Bit Set', grade: null, mrp_ex_gst: null, variant_mrp_min: '100', variant_mrp_max: '300', brand_name: null })]
const entry = (over: Record<string, unknown>) => ({
  target: 'products', status: 'done', total: 2, processed: 2, failed_count: 0, failures: [], error: null, applied_by: null, rolled_back_at: null,
  is_rollback: false, counts: {}, sample: [], ...over,
})
const logs = [
  entry({ id: 'l1', operation: 'inflate_price', product_count: 2, applied_by: 'admin', applied_at: '2026-03-01T10:00:00Z', value: '10', counts: { products: 1, variants: 1 }, sample: [{ id: 'p1', name: 'Hammer Drill', before: { mrp_ex_gst: 900, discount: null } }] }),
  entry({ id: 'l2', operation: 'set_selling_unit', product_count: 1, applied_at: '2026-03-02T10:00:00Z', rolled_back_at: '2026-03-03T10:00:00Z', value: { unit: 'box', factor: 12 }, counts: { products: 1 } }),
]
const fetchMock = vi.fn()
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
// Controls is the store owner's: the page lets nobody else in, and write access follows the owner's plan.
const draw = (scopes = ['controls:write']) =>
  render(
    <AdminScopesProvider role="super_admin" scopes={scopes}>
      <ControlsClient categories={[{ id: 'c1', name: 'Power Tools', parent_category_id: null }]} brands={[{ id: 'b1', name: 'Bosch' }]} specFields={[]} />
    </AdminScopesProvider>
  )
const historyLoads = () => fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/admin/controls/rollback?') && !String(c[0]).includes('check=')).length

async function chooseOp(key: string) {
  await screen.findByText('Hammer Drill')
  fireEvent.change(screen.getByLabelText('Choose operation…'), { target: { value: key } })
}

describe('ControlsClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams('category_id=c1')
    cfg.region = undefined
    for (const m of [push, showToast, confirm]) m.mockReset()
    confirm.mockResolvedValue(true)
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/controls/rollback?')) return json(true, { logs, hasMore: false })
      if (url.startsWith('/api/admin/controls?')) return json(true, { products })
      if (url === '/api/admin/controls' && init?.method === 'POST') return json(true, { success: true, log_id: 'l9', status: 'queued', total: 2 })
      if (url === '/api/admin/controls/rollback') return json(true, { success: true, log_id: 'l10', rollback_of: 'l1', status: 'queued', total: 2 })
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.useRealTimers())

  it('prompts for filters when none are set', async () => {
    sp = new URLSearchParams()
    draw()
    expect(screen.getByText('Add one or more filters above to load products.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(c => String(c[0]).startsWith('/api/admin/controls?'))).toBe(false)
  })

  it('takes several categories, brands and stock states, one status', () => {
    draw()
    expect(panel.filters.map((f: any) => [f.name, !!f.multi])).toEqual([['category_id', true], ['brand_id', true], ['is_active', false], ['stock', true]])
  })

  it('loads products for the active filters with prices, all selected', async () => {
    draw()
    expect(await screen.findByText('Hammer Drill')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/controls?category_id=c1')
    expect(screen.getByText('2 of 2 selected')).toBeInTheDocument()
    expect(screen.getByText('₹1000.00 ex-GST · 10% off')).toBeInTheDocument()
    expect(screen.getByText('₹100.00–₹300.00 ex-GST (variants)')).toBeInTheDocument()
    expect(screen.getByText('Grade: 8.8')).toBeInTheDocument()
  })

  it('outside India offers no GST rate, HSN code, ex-GST MRP or COD change and shows no rupee sign', async () => {
    cfg.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    draw()
    await screen.findByText('Hammer Drill')
    const ops = Array.from((screen.getByLabelText('Choose operation…') as HTMLSelectElement).options).map(o => o.value)
    expect(ops).toContain('inflate_price')
    for (const key of ['set_gst_percentage', 'set_hsn_code', 'set_mrp_ex_gst', 'set_cod_allowed']) expect(ops).not.toContain(key)
    expect(screen.queryByText(/₹/)).toBeNull()
  })

  it("hands the filter panel prices in the store's own money", async () => {
    draw()
    await screen.findByText('Hammer Drill')
    const units = (region?: any) => regionFields(panel.fields, region).filter(f => /(price|MRP) range/i.test(f.label)).map(f => f.unit)
    expect(units()).toEqual(['₹', '₹'])
    expect(units({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })).toEqual(['€', '€'])
  })

  it('shows the load error and the no-match empty state', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.startsWith('/api/admin/controls?') ? json(false, { error: 'Query failed' }) : json(true, { logs: [] })))
    draw()
    expect(await screen.findByText('Query failed')).toBeInTheDocument()
    expect(screen.getByText('No active products match the current filters.')).toBeInTheDocument()
  })

  it('Clear all navigates back to the bare path', async () => {
    draw()
    await screen.findByText('Hammer Drill')
    expect(screen.getByRole('button', { name: 'Clear all' })).toHaveClass('max-md:hit-44')
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(push).toHaveBeenCalledWith('/admin/controls')
  })

  it('deselect all disables Apply, selecting a single product re-enables it', async () => {
    draw()
    await chooseOp('set_discount')
    fireEvent.change(screen.getByPlaceholderText('0–100'), { target: { value: '15' } })
    expect(screen.getByRole('button', { name: 'Apply to 2 products' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Deselect All' })).toHaveClass('max-md:hit-44')
    fireEvent.click(screen.getByRole('button', { name: 'Deselect All' }))
    expect(screen.getByRole('button', { name: 'Apply to 0 products' })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /Hammer Drill/ }))
    expect(screen.getByRole('button', { name: 'Apply to 1 product' })).toBeEnabled()
  })

  it('starts a numeric operation after confirmation and shows it in History', async () => {
    draw()
    await chooseOp('inflate_price')
    await waitFor(() => expect(historyLoads()).toBe(1))
    fireEvent.change(screen.getByPlaceholderText('e.g. 10'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Inflate Price started. History below shows its progress.', 'success'))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Apply: Inflate Price?', variant: 'default' }))
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/controls' && c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ operation: 'inflate_price', value: '10', product_ids: ['p1', 'p2'], inherit_to_variants: true })
    await waitFor(() => expect(historyLoads()).toBe(2))
  })

  it('takes a launch date from our own calendar, and no date takes it off', async () => {
    draw()
    await chooseOp('set_launch_date')
    const value = screen.getByRole('button', { name: 'Value' })
    fireEvent.click(value)
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    const posted = () => fetchMock.mock.calls.filter(c => c[0] === '/api/admin/controls' && c[1]?.method === 'POST').map(c => JSON.parse(c[1].body))
    await waitFor(() => expect(posted()).toHaveLength(1))
    expect(posted()[0]).toMatchObject({ operation: 'set_launch_date', value: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('uses a danger confirm for destructive operations and skips the request when declined', async () => {
    confirm.mockResolvedValue(false)
    draw()
    await chooseOp('set_active')
    fireEvent.change(screen.getByLabelText('Select…'), { target: { value: 'false' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false)
  })

  it('toasts the server error when applying fails', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return json(false, { error: 'Not permitted' })
      if (url.includes('rollback?')) return json(true, { logs: [] })
      return json(true, { products })
    })
    draw()
    await chooseOp('set_hsn_code')
    fireEvent.change(screen.getByPlaceholderText('e.g. 73181500'), { target: { value: '7318' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not permitted', 'error'))
  })

  it('follows a running change in History, holds the next one back, and shows the products again when it ends', async () => {
    const running = entry({ id: 'l3', operation: 'set_discount', product_count: 2, applied_at: '2026-03-04T10:00:00Z', status: 'running', processed: 1, total: 2, value: '15' })
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/admin/controls/rollback?')) return json(true, { logs: [running, ...logs] })
      if (url === '/api/admin/controls/jobs/l3') return json(true, { job: { ...running, status: 'partial', processed: 2, failed_count: 1 } })
      return json(true, { products })
    })
    draw()
    await chooseOp('set_discount')
    fireEvent.change(screen.getByPlaceholderText('0–100'), { target: { value: '15' } })
    expect(await screen.findByText('1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Running')).toBeInTheDocument()
    expect(screen.getByText('A change is still running. The next one can start when it has finished.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply to 2 products' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Rollback' })).toBeDisabled()
    // Its reason is a title a phone cannot show: there it waits out of sight until the change ends.
    expect(screen.getByRole('button', { name: 'Rollback' }).className).toContain('max-md:hidden')
    const productLoads = () => fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/admin/controls?')).length
    const before = productLoads()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('"Set Discount %" is partly done: 1 failed. History lists why.', 'warning'), { timeout: 4000 })
    await waitFor(() => expect(productLoads()).toBeGreaterThan(before))
    expect(historyLoads()).toBeGreaterThan(1)
  })

  it('posts a selling-unit value with the factor and quantity limits', async () => {
    draw()
    await chooseOp('set_selling_unit')
    fireEvent.change(screen.getByLabelText('— pick —'), { target: { value: 'dozen' } })
    expect(screen.getAllByText('(fixed)').length).toBe(2)
    fireEvent.change(screen.getByPlaceholderText('e.g. Box of 100'), { target: { value: 'Carton of 24' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. 50'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/controls' && c[1]?.method === 'POST')).toBe(true))
    const body = JSON.parse(fetchMock.mock.calls.find(c => c[0] === '/api/admin/controls' && c[1]?.method === 'POST')![1].body)
    expect(body.value).toEqual({ unit: 'dozen', factor: 12, dimension: 'count', display_label: 'Carton of 24', min_qty: 1, max_qty: 10, qty_step: 1 })
  })

  it('a unit of its own goes back to the list with a named button, its arrow turned for right-to-left by the page', async () => {
    draw()
    await chooseOp('set_selling_unit')
    fireEvent.change(screen.getByLabelText('— pick —'), { target: { value: '__custom' } })
    const back = screen.getByRole('button', { name: 'Pick from list' })
    expect(back).toHaveClass('max-md:min-w-control')
    expect(back.querySelector('svg')?.getAttribute('class')).toContain('lucide-chevron-left')
    fireEvent.click(back)
    expect(screen.getByLabelText('— pick —')).toBeInTheDocument()
  })

  it('replacing images: validates the file type, then uploads multipart and polls the job to completion', async () => {
    draw()
    await chooseOp('set_images')
    const input = document.getElementById('bulk-image-input') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'doc.pdf', { type: 'application/pdf' })] } })
    expect(screen.getByText('"doc.pdf" — only JPEG, PNG, WebP allowed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply to 2 products' })).toBeDisabled()
    let n = 0
    const made = vi.fn(() => `blob:${++n}`)
    const givenBack = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: made, revokeObjectURL: givenBack }))
    fireEvent.change(input, { target: { files: [new File(['x'], 'new.png', { type: 'image/png' })] } })
    expect(screen.getByText('new.png')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'new.png' })).toHaveStyle({ backgroundImage: 'url("blob:1")' })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (url === '/api/admin/controls' && init?.method === 'POST') return json(true, { success: true, log_id: 'l7', status: 'queued', total: 1, skipped: 1 })
      if (url.includes('rollback?')) return json(true, { logs: [] })
      return json(true, { products })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        'Replace Images started. History below shows its progress. 1 product was skipped: it has no image in that slot.',
        'success'
      )
    )
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/controls' && c[1]?.method === 'POST')!
    expect(post[1].body).toBeInstanceOf(FormData)
    expect(post[1].body.get('operation')).toBe('set_images')
    expect(post[1].body.get('slot')).toBe('1')
    expect(post[1].body.get('image_0').name).toBe('new.png')
    // One preview address per picked file, however often the page draws; given back once the file is gone.
    expect(made).toHaveBeenCalledTimes(1)
    expect(givenBack).toHaveBeenCalledWith('blob:1')
  })

  it('picks a gallery image for the replacement', async () => {
    draw()
    await chooseOp('set_images')
    fireEvent.click(screen.getByRole('button', { name: 'Gallery' }))
    fireEvent.click(screen.getByText('Choose from gallery'))
    fireEvent.click(screen.getByText('pick-gallery'))
    expect(await screen.findByText('Hero shot')).toBeInTheDocument()
    expect(screen.getByText('From gallery')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply to 2 products' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('button', { name: 'Apply to 2 products' })).toBeDisabled()
  })

  it('lists the operation history with value summaries and expands a row to its snapshot', async () => {
    draw()
    expect(await screen.findByText('— 10')).toBeInTheDocument()
    expect(screen.getByText('— box (×12)')).toBeInTheDocument()
    expect(screen.getByText(/\(\+ 1 variant\)/)).toBeInTheDocument()
    expect(screen.getByText(/Rolled back/)).toBeInTheDocument()
    expect(screen.getAllByText('Done')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Rollback' }).className).not.toContain('max-md:hidden')
    // globals.css turns the chevron for right-to-left; a turn of its own would point it back.
    expect(document.querySelector('.lucide-chevron-right')?.getAttribute('class')).not.toMatch(/rtl:/)
    fireEvent.click(screen.getByText('— 10').closest('[aria-expanded]')!)
    expect(screen.getByText('mrp_ex_gst:')).toBeInTheDocument()
    expect(screen.getByText('Rollback also restores 1 variant.')).toBeInTheDocument()
  })

  it('lists what failed in a partly done change', async () => {
    const partial = entry({ id: 'l4', operation: 'set_featured', product_count: 3, applied_at: '2026-03-05T10:00:00Z', status: 'partial', processed: 3, total: 3, failed_count: 1, value: 'true', counts: { products: 2 }, failures: [{ id: 'p3', name: 'Old Saw', reason: 'row locked' }] })
    fetchMock.mockImplementation(async (url: string) => (url.includes('rollback?') ? json(true, { logs: [partial] }) : json(true, { products })))
    draw()
    expect(await screen.findByText('Partly done')).toBeInTheDocument()
    expect(screen.getByText('1 failed')).toBeInTheDocument()
    fireEvent.click(screen.getByText('1 failed').closest('[aria-expanded]')!)
    expect(screen.getByText('What failed')).toBeInTheDocument()
    expect(screen.getByText('Old Saw')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rollback' })).toBeEnabled()
  })

  it('starts the rollback of a logged operation as a job of its own', async () => {
    draw()
    fireEvent.click(await screen.findByRole('button', { name: 'Rollback' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Rolling back "Inflate Price". History below shows its progress.', 'success'))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Undo operation?', variant: 'danger' }))
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/controls/rollback' && c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ log_id: 'l1' })
    await waitFor(() => expect(historyLoads()).toBe(2))
  })

  it('says in the confirm box how many rows were changed since and stay as they are', async () => {
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) =>
      url === '/api/admin/controls/rollback?check=l1' ? json(true, { changed: 3, legacy: false }) : base(url, init)
    )
    draw()
    fireEvent.click(await screen.findByRole('button', { name: 'Rollback' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(confirm.mock.calls[0][0].message).toBe(
      'This puts back what "Inflate Price" changed. It runs in the background; History shows its progress. 3 of them were changed since and stay as they are.'
    )
  })

  it('warns that rolling back an older change overwrites what was edited since', async () => {
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: any) => (url.includes('check=') ? json(true, { changed: 0, legacy: true }) : base(url, init)))
    draw()
    fireEvent.click(await screen.findByRole('button', { name: 'Rollback' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(confirm.mock.calls[0][0].message).toContain('This change is older than the check for later edits: anything edited since then is overwritten too.')
  })

  it('lists by name what a rollback left as it was', async () => {
    const back = entry({ id: 'r2', operation: 'inflate_price', product_count: 3, applied_at: '2026-03-06T10:00:00Z', is_rollback: true, counts: {}, changed_count: 52, changed_since: [{ id: 'p1', name: 'Hammer Drill' }, { id: 'p2', name: null }] })
    fetchMock.mockImplementation(async (url: string) => (url.includes('rollback?') ? json(true, { logs: [back] }) : json(true, { products })))
    draw()
    const line = await screen.findByText('52 left as they were: changed since')
    fireEvent.click(line.closest('[aria-expanded]')!)
    expect(screen.getByText('Changed since, so left as they were')).toBeInTheDocument()
    expect(screen.getAllByText('Hammer Drill').length).toBeGreaterThan(0)
    expect(screen.getByText('p2')).toBeInTheDocument()
    expect(screen.getByText('50 more; only the first 50 are listed.')).toBeInTheDocument()
  })

  it('offers no rollback for a rollback, an entry rolled back already, or one that changed nothing', async () => {
    const list = [
      entry({ id: 'r1', operation: 'inflate_price', product_count: 2, applied_at: '2026-03-06T10:00:00Z', is_rollback: true, counts: {} }),
      entry({ id: 'n1', operation: 'set_featured', product_count: 2, applied_at: '2026-03-07T10:00:00Z', status: 'failed', failed_count: 2, counts: {} }),
      logs[1],
    ]
    fetchMock.mockImplementation(async (url: string) => (url.includes('rollback?') ? json(true, { logs: list }) : json(true, { products })))
    draw()
    expect(await screen.findByText('Rollback: Inflate Price')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rollback' })).toBeNull()
  })

  it('hides Apply and Rollback without write access, and shows an empty history', async () => {
    draw(['controls:read'])
    await screen.findByText('Hammer Drill')
    expect(screen.getByRole('button', { name: 'Apply to 2 products', hidden: true })).toHaveClass('hidden')
    expect(await screen.findByText('— 10')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rollback' })).toBeNull()
    fetchMock.mockImplementation(async (url: string) => (url.includes('rollback?') ? json(true, { logs: [] }) : json(true, { products })))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('No operations recorded yet.')).toBeInTheDocument()
  })

  it('shows the history load error', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.includes('rollback?') ? json(false, { error: 'History down' }) : json(true, { products })))
    draw()
    expect(await screen.findByText('History down')).toBeInTheDocument()
  })
})
