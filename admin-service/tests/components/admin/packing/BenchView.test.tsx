import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite, useHasScope: () => scopes.canWrite, RequireWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

vi.mock('@admin/app/(admin)/admin/orders/packing/LabelsPanel', () => ({ default: () => null }))
import { ToastProvider } from '@/contexts/ToastContext'
import BenchView from '@admin/app/(admin)/admin/orders/packing/BenchView'

const queueRow = { id: 'o1', orderNumber: 'ORD-1', firstName: 'Asha', city: 'Pune', lines: 1, units: 2, ageMinutes: 5, isCod: true, hasNote: false, hasGift: false, status: 'confirmed' }
const nextRow = { ...queueRow, id: 'o2', orderNumber: 'ORD-2' }

function benchPayload(over: Record<string, any> = {}) {
  const packed = over.packed ?? 0
  return {
    session: { id: 's1', orderId: 'o1', status: over.status ?? 'packing', startedAt: '2026-12-12T05:00:00Z', holdReason: null },
    warehouse: { id: 'w1', name: 'Main', code: 'MAIN' },
    order: { id: 'o1', orderNumber: 'ORD-1', status: over.orderStatus ?? 'confirmed', customerName: 'Asha Rao', city: 'Pune', isCod: true, codAmount: 499, notes: null, hasGift: false, awbNumber: null },
    items: [{ id: 'i1', productId: 'p1', variantId: null, name: 'Travel pouch', sku: 'FL-TP', variantName: null, imageUrl: null, qty: 2, serialized: false, batchTracked: false, bins: ['A-01'], lengthCm: null, breadthCm: null, heightCm: null, weightGrams: null }],
    events: [],
    tally: { lines: [{ itemId: 'i1', qty: 2, packed, short: 0, damaged: 0, remaining: 2 - packed, done: packed >= 2 }], packed, total: 2, short: 0, damaged: 0, complete: packed >= 2 },
    packages: [],
    photos: [],
    boxes: [],
    settings: { requireBox: false, requireWeight: false, requireSealedPhoto: false, scanEachUnit: false, autoBookOnSeal: false, autoPrintLabel: false, weightTolerancePct: 15 },
    assignments: { batch_assignments: [], serial_assignments: [{ order_item_id: 'i1', serial_number: 'S1' }] },
  }
}

type Answer = { status?: number; body: unknown } | undefined
type Handler = (url: string, init?: RequestInit) => Answer | Promise<Answer>
let calls: { url: string; method: string; body?: any }[] = []
let queue: any[] = []
let benchOver: Record<string, any> = {}
let extra: Handler = () => undefined

function install() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      let body: any
      try { body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined } catch { body = undefined }
      calls.push({ url, method, body })
      const r = (await extra(url, init)) ??
        (url.includes('/queue') ? { body: { queue } }
        : url.includes('/pick-list') ? { body: { bins: [] } }
        : url.endsWith('/packing/sessions') ? { body: { session: { id: 's1' } } }
        : url.includes('/events') ? { body: { event: { id: 'e1' } } }
        : url.includes('/packing/sessions/s1') && method === 'GET' ? { body: benchPayload(benchOver) }
        : { body: {} })
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
    })
  )
}

let scan: ((code: string) => Promise<void> | void) | null = null
const mount = () => render(<ToastProvider><BenchView warehouseId="w1" registerScan={fn => (scan = fn)} /></ToastProvider>)
const sent = (re: RegExp, method = 'POST') => calls.find(c => re.test(c.url) && c.method === method)

describe('BenchView', () => {
  beforeEach(() => {
    calls = []
    queue = [queueRow, nextRow]
    benchOver = {}
    extra = () => undefined
    scan = null
    install()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    region = undefined
  })

  it('lists the queue and opens an order on the bench', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    expect(await screen.findByText('Travel pouch')).toBeTruthy()
    expect(sent(/\/packing\/sessions$/)!.body).toEqual({ orderId: 'o1', warehouseId: 'w1' })
    expect(screen.getByText('A-01')).toBeTruthy()
  })

  it('keeps the items and the panels inside a narrow screen, however long a product name is', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    const cards = (await screen.findByText('Travel pouch')).closest('article')!.parentElement!
    for (const grid of [cards, cards.parentElement!.parentElement!]) expect(grid.className).toMatch(/(^| )grid grid-cols-1 /)
  })

  it('packs the open quantity with Packed and offers Undo', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Packed' }))
    await waitFor(() => expect(sent(/\/events$/)).toBeTruthy())
    expect(sent(/\/events$/)!.body).toMatchObject({ kind: 'pack', orderItemId: 'i1', quantity: 2 })
    fireEvent.click(await screen.findByRole('button', { name: /Undo/ }))
    await waitFor(() => expect(sent(/events\/e1\/undo$/)).toBeTruthy())
  })

  it('packs one unit for a scanned product and records a wrong item otherwise', async () => {
    extra = (url, init) => (url.endsWith('/scan/resolve') ? { body: JSON.parse(String(init!.body)).code === 'FL-TP' ? { kind: 'product', item: { product_id: 'p1' } } : { kind: 'product', item: { product_id: 'zzz' } } } : undefined)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    await screen.findByText('Travel pouch')
    await act(async () => { await scan!('FL-TP') })
    expect(calls.filter(c => /\/events$/.test(c.url)).at(-1)!.body).toMatchObject({ kind: 'pack', orderItemId: 'i1', quantity: 1, code: 'FL-TP' })
    await act(async () => { await scan!('OTHER') })
    expect(calls.filter(c => /\/events$/.test(c.url)).at(-1)!.body).toMatchObject({ kind: 'wrong_item', code: 'OTHER' })
    expect(await screen.findByText(/Wrong item/)).toBeTruthy()
  })

  it('opens an order scanned by number', async () => {
    extra = url => (url.endsWith('/packing/lookup') ? { body: { orderId: 'o1', orderNumber: 'ORD-1', sessionId: null } } : undefined)
    mount()
    await screen.findByRole('button', { name: /ORD-1/ })
    await act(async () => { await scan!('ORD-1') })
    expect(await screen.findByText('Travel pouch')).toBeTruthy()
  })

  it('says it opened a scanned order only when it did', async () => {
    let refused = true
    extra = url =>
      url.endsWith('/packing/lookup')
        ? { body: { orderId: 'o1', orderNumber: 'ORD-1', sessionId: null } }
        : refused && url.endsWith('/packing/sessions')
          ? { status: 409, body: { error: 'This order is still waiting for its payment.' } }
          : undefined
    mount()
    await screen.findByRole('button', { name: /ORD-1/ })
    await act(async () => { await scan!('ORD-1') })
    expect(await screen.findByText('This order is still waiting for its payment.')).toBeTruthy()
    expect(screen.queryByText('Opened ORD-1')).toBeNull()
    refused = false
    await act(async () => { await scan!('ORD-1') })
    expect(await screen.findByText('Opened ORD-1')).toBeTruthy()
  })

  it('highlights the items in a scanned bin', async () => {
    extra = url => (url.endsWith('/scan/resolve') ? { body: { kind: 'location', location: { display_code: 'A-01' } } } : undefined)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    await screen.findByText('Travel pouch')
    await act(async () => { await scan!('a-01') })
    expect(await screen.findByText(/Bin A-01: 1 item to pick/)).toBeTruthy()
  })

  it('moves a confirmed order to processing with the scanned serials, seals, then opens the next order', async () => {
    benchOver = { packed: 2 }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next ORD-2/ }))
    await waitFor(() => expect(sent(/\/seal$/)).toBeTruthy())
    const patch = sent(/\/api\/orders\/o1$/, 'PATCH')!
    expect(patch.body).toEqual({ status: 'processing', serial_assignments: [{ order_item_id: 'i1', serial_number: 'S1' }] })
    expect(calls.findIndex(c => c === patch)).toBeLessThan(calls.findIndex(c => /\/seal$/.test(c.url)))
    await waitFor(() => expect(calls.filter(c => /\/packing\/sessions$/.test(c.url) && c.method === 'POST')).toHaveLength(2))
    expect(calls.filter(c => /\/packing\/sessions$/.test(c.url)).at(-1)!.body.orderId).toBe('o2')
  })

  const autoBook = () => {
    extra = (url, init) =>
      url.includes('/packing/sessions/s1') && (init?.method ?? 'GET') === 'GET'
        ? { body: { ...benchPayload({ packed: 2, orderStatus: 'processing' }), settings: { ...benchPayload().settings, autoBookOnSeal: true } } }
        : undefined
  }

  it('books on seal when the setting is on', async () => {
    autoBook()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    await waitFor(() => expect(sent(/\/book$/)).toBeTruthy())
  })

  it('books nothing on seal abroad, the setting on or not', async () => {
    region = GERMANY
    autoBook()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    await waitFor(() => expect(sent(/\/seal$/)).toBeTruthy())
    await waitFor(() => expect(calls.filter(c => /\/packing\/sessions$/.test(c.url) && c.method === 'POST')).toHaveLength(2))
    expect(sent(/\/book$/)).toBeUndefined()
  })

  it("links the courier's label in India only", async () => {
    extra = (url, init) =>
      url.includes('/packing/sessions/s1') && (init?.method ?? 'GET') === 'GET'
        ? { body: { ...benchPayload(), order: { ...benchPayload().order, awbNumber: '111' } } }
        : undefined
    const openBench = async () => {
      mount()
      fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
      expect(await screen.findByRole('link', { name: 'Invoice' })).toBeTruthy()
    }
    await openBench()
    expect(screen.getByRole('link', { name: 'Label' })).toBeTruthy()
    cleanup()
    region = GERMANY
    await openBench()
    expect(screen.queryByRole('link', { name: 'Label' })).toBeNull()
  })

  it('skips the status PATCH for an order already processing', async () => {
    benchOver = { packed: 2, orderStatus: 'processing' }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    await waitFor(() => expect(sent(/\/seal$/)).toBeTruthy())
    expect(sent(/\/api\/orders\/o1$/, 'PATCH')).toBeUndefined()
  })

  it('stays on the order and says what is missing when the seal is refused', async () => {
    extra = (url, init) => (url.endsWith('/seal') && init?.method === 'POST' ? { status: 422, body: { error: 'The box is not ready to seal', problems: ['noWeight'] } } : undefined)
    benchOver = { packed: 2, orderStatus: 'processing' }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    expect(await screen.findByText('Enter the weight')).toBeTruthy()
    expect(calls.filter(c => /\/packing\/sessions$/.test(c.url))).toHaveLength(1)
  })

  it('leaves the order where it is when the parcel is not ready', async () => {
    extra = (url, init) => (url.endsWith('/seal') && init?.method === 'POST' ? { status: 422, body: { error: 'The box is not ready to seal', problems: ['incomplete'] } } : undefined)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    expect(await screen.findByText('Some items are not packed')).toBeTruthy()
    expect(sent(/\/api\/orders\/o1$/, 'PATCH')).toBeUndefined()
    expect(calls.filter(c => /\/packing\/sessions$/.test(c.url))).toHaveLength(1)
  })

  it.each([
    ['the field was just left', true],
    ['the cursor is still in the field', false],
  ])('takes along the weight typed before Seal when %s', async (_, left) => {
    let weight: number | null = null
    extra = async (url, init) => {
      const method = init?.method ?? 'GET'
      if (method === 'PUT' && url.endsWith('/packages')) {
        await new Promise(r => setTimeout(r, 30))
        weight = JSON.parse(String(init!.body)).packages[0].weightGrams
        return { body: {} }
      }
      if (url.endsWith('/seal')) return weight ? { body: {} } : { status: 422, body: { error: 'The box is not ready to seal', problems: ['noWeight'] } }
      if (!url.includes('/packing/sessions/s1') || method !== 'GET') return undefined
      const p = benchPayload({ packed: 2 })
      return { body: { ...p, packages: [{ id: 'pk1', packageNo: 1, boxId: null, weightGrams: weight, awbNumber: null, items: [] }], settings: { ...p.settings, requireWeight: true } } }
    }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    const field = await screen.findByLabelText('Weight')
    field.focus()
    fireEvent.change(field, { target: { value: '0.85' } })
    if (left) fireEvent.blur(field)
    fireEvent.click(screen.getByRole('button', { name: /Seal & next/ }))
    await waitFor(() => expect(calls.filter(c => /\/packing\/sessions$/.test(c.url)).at(-1)!.body.orderId).toBe('o2'))
    expect(weight).toBe(850)
    expect(screen.queryByText('Enter the weight')).toBeNull()
  })

  it('does not move the order when the status PATCH fails', async () => {
    extra = (url, init) => (url.includes('/api/orders/o1') && init?.method === 'PATCH' ? { status: 400, body: { error: 'Insufficient stock' } } : undefined)
    benchOver = { packed: 2 }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Seal & next/ }))
    expect(await screen.findByText('Insufficient stock')).toBeTruthy()
    expect(sent(/\/seal$/)).toBeUndefined()
  })

  it('puts an order on hold with a reason and moves to the next', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hold' }))
    // the item card has a Damaged button too; the reason chip is the later one
    fireEvent.click(screen.getAllByRole('button', { name: 'Damaged' }).at(-1)!)
    fireEvent.click(screen.getByRole('button', { name: 'Put on hold' }))
    await waitFor(() => expect(sent(/\/hold$/)).toBeTruthy())
    expect(sent(/\/hold$/)!.body).toEqual({ reason: 'damaged', note: '' })
  })

  it('marks an order that goes out unpaid, in the queue and on the bench', async () => {
    queue = [{ ...queueRow, isCod: false, unpaid: true }]
    extra = (url, init) =>
      url.includes('/packing/sessions/s1') && (init?.method ?? 'GET') === 'GET'
        ? { body: { ...benchPayload(), order: { ...benchPayload().order, isCod: false, codAmount: 0, unpaid: true } } }
        : undefined
    mount()
    const row = await screen.findByRole('button', { name: /ORD-1/ })
    expect(row.textContent).toContain('Unpaid')
    expect(row.textContent).not.toContain('COD')
    fireEvent.click(row)
    await screen.findByText('Travel pouch')
    expect(screen.getAllByText('Unpaid')).toHaveLength(2)
  })

  it('keeps the packing status on the phone line, "+n" opens the place and the flags, and the note closes', async () => {
    extra = (url, init) =>
      url.includes('/packing/sessions/s1') && (init?.method ?? 'GET') === 'GET'
        ? { body: { ...benchPayload(), order: { ...benchPayload().order, hasGift: true, notes: 'Leave at the gate' } } }
        : undefined
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /ORD-1/ }))
    await screen.findByText('Travel pouch')
    const more = screen.getByRole('button', { name: 'Details: 2 more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    const panel = document.getElementById(more.getAttribute('aria-controls')!)!
    expect(panel.textContent).toContain('Pune · Main')
    expect(panel.textContent).toContain('COD')
    expect(panel.textContent).toContain('Gift')
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(screen.queryByText('Leave at the gate')).toBeNull()
  })

  it('shows an empty state when nothing is waiting', async () => {
    queue = []
    mount()
    expect(await screen.findAllByText(/Nothing waiting|No orders waiting/)).toBeTruthy()
  })

  it('on a phone keeps no empty card under the queue and brings an opened order into view', async () => {
    const into = vi.fn()
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(into)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767'), media: q, addEventListener() {}, removeEventListener() {} }))
    const { container } = mount()
    const row = await screen.findByRole('button', { name: /ORD-1/ })
    expect(container.querySelector('section')!.className).toContain('max-md:hidden')
    fireEvent.click(row)
    await screen.findByText('Travel pouch')
    expect(container.querySelector('section')!.className).not.toContain('max-md:hidden')
    expect(into).toHaveBeenCalledWith({ block: 'start' })
  })

  it('still says on a phone that packing needs the permission', async () => {
    scopes.canWrite = false
    const { container } = mount()
    await screen.findByRole('button', { name: /ORD-1/ })
    expect(screen.getByText(/Packing needs the packing write permission/)).toBeTruthy()
    expect(container.querySelector('section')!.className).not.toContain('max-md:hidden')
    scopes.canWrite = true
  })
})
