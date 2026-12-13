import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { stubFetch } from './_setup'
beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import RecordPicker, { useRecordSearch } from '@/components/team-hub/RecordPicker'
import { RecordCardsProvider, RecordCardView, RecordChip } from '@/components/team-hub/RecordCards'
import { KIND_META, rupees } from '@/components/team-hub/records'

const O1 = '11111111-1111-4111-8111-111111111111'
const O2 = '22222222-2222-4222-8222-222222222222'
const P1 = '33333333-3333-4333-8333-333333333333'

const wrap = (ui: React.ReactNode) => render(<RecordCardsProvider apiBase="/api/t">{ui}</RecordCardsProvider>)

describe('RecordCardView', () => {
  it('shows a skeleton, then the card, resolving every card of a window in one POST', async () => {
    const calls = stubFetch([
      ['POST /api/t/records/resolve', { cards: [
        { kind: 'order', id: O1, access: 'ok', title: 'Order #1042', subtitle: 'Asha Rao', status: 'shipped', amount: 12345.5, date: '2026-12-10T10:00:00Z', href: '/admin/orders/o1/view' },
        { kind: 'order', id: O2, access: 'ok', title: 'Order #1043', subtitle: null, amount: 10 },
      ] }],
    ])
    wrap(
      <>
        <RecordCardView record={{ kind: 'order', id: O1 }} />
        <RecordCardView record={{ kind: 'order', id: O2 }} />
      </>
    )
    expect(screen.getAllByLabelText('Loading order')).toHaveLength(2)
    expect(await screen.findByText('Order #1042')).toBeTruthy()
    expect(screen.getByText('Order #1043')).toBeTruthy()
    const posts = calls.filter(c => c.url.endsWith('/records/resolve'))
    expect(posts).toHaveLength(1)
    expect(posts[0].body.refs).toEqual([{ kind: 'order', id: O1 }, { kind: 'order', id: O2 }])
    expect(screen.getByText('shipped')).toBeTruthy()
    expect(screen.getByText('₹12,345.5')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Order #1042/ }).getAttribute('href')).toBe('/admin/orders/o1/view')
  })

  it('a denied card shows a lock and a sentence, and no record data', async () => {
    stubFetch([['POST /api/t/records/resolve', { cards: [{ kind: 'invoice', id: O1, access: 'denied', title: 'INV/24-25/0012', amount: 999, subtitle: 'Secret Customer', href: '/admin/invoices/x/view' }] }]])
    const { container } = wrap(<RecordCardView record={{ kind: 'invoice', id: O1 }} />)
    expect(await screen.findByText("You don't have access to this invoice")).toBeTruthy()
    expect(container.textContent).not.toContain('INV/24-25/0012')
    expect(container.textContent).not.toContain('Secret Customer')
    expect(container.textContent).not.toContain('999')
    expect(container.querySelector('a')).toBeNull()
  })

  it('a missing card says it is gone', async () => {
    stubFetch([['POST /api/t/records/resolve', { cards: [{ kind: 'purchase_order', id: O1, access: 'missing' }] }]])
    wrap(<RecordCardView record={{ kind: 'purchase_order', id: O1 }} />)
    expect(await screen.findByText('This purchase order is no longer available')).toBeTruthy()
  })

  it('a product card shows its price and stock', async () => {
    stubFetch([['POST /api/t/records/resolve', { cards: [
      { kind: 'product', id: P1, access: 'ok', title: 'Drill', image: 'https://img/d.png', price: 2499, stock: 12, href: '/admin/products/p/view' },
      { kind: 'product', id: O2, access: 'ok', title: 'Saw', price: 100, stock: 0 },
    ] }]])
    wrap(
      <>
        <RecordCardView record={{ kind: 'product', id: P1 }} />
        <RecordCardView record={{ kind: 'product', id: O2 }} />
      </>
    )
    expect(await screen.findByText('12 in stock')).toBeTruthy()
    expect(screen.getByText('₹2,499')).toBeTruthy()
    expect(screen.getByText('Out of stock')).toBeTruthy()
  })

  it('treats a failed lookup as unavailable without caching it', async () => {
    stubFetch([['POST /api/t/records/resolve', { error: 'boom' }, 500]])
    wrap(<RecordCardView record={{ kind: 'order', id: O1 }} />)
    expect(await screen.findByText('This order is no longer available')).toBeTruthy()
  })

  it('a chip uses the picked title without asking the server', () => {
    const calls = stubFetch([])
    const onRemove = vi.fn()
    wrap(<RecordChip record={{ kind: 'order', id: O1 }} label="Order #1042" onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Order #1042' }))
    expect(onRemove).toHaveBeenCalled()
    expect(calls).toHaveLength(0)
  })
})

describe('RecordPicker', () => {
  const hits = [
    { kind: 'order', id: O1, title: 'Order #1042', subtitle: 'Asha Rao' },
    { kind: 'customer', id: O2, title: 'Asha Rao', subtitle: 'asha@x.co' },
  ]

  it('searches as you type, narrows by kind chip, and picks with the keyboard', async () => {
    const calls = stubFetch([['GET /api/t/records/search', { hits }]])
    const onPick = vi.fn()
    render(<RecordPicker apiBase="/api/t" onPick={onPick} onClose={() => {}} />)
    const box = screen.getByLabelText('Search records')
    fireEvent.change(box, { target: { value: 'asha' } })
    expect(await screen.findByRole('option', { name: /Order #1042/ })).toBeTruthy()
    expect(calls.at(-1)!.url).toBe('/api/t/records/search?q=asha')
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/t/records/search?q=asha&kind=order'))
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(hits[1])
  })

  it('offers all the kind chips and closes on Escape', () => {
    stubFetch([])
    const onClose = vi.fn()
    render(<RecordPicker apiBase="/api/t" onPick={() => {}} onClose={onClose} />)
    for (const n of ['All', 'Orders', 'Invoices', 'Quotations', 'Cash sales', 'Products', 'Customers', 'Purchase orders', 'Suppliers', 'Returns', 'Replacements', 'Shipments', 'Tasks']) expect(screen.getByRole('button', { name: n })).toBeTruthy()
    fireEvent.keyDown(screen.getByLabelText('Search records'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('makes no request for an empty query', () => {
    const calls = stubFetch([])
    function Probe() {
      const r = useRecordSearch('/api/t', '  ')
      return <p>{r.hits.length}</p>
    }
    render(<Probe />)
    expect(calls).toHaveLength(0)
  })
})

describe('record kinds', () => {
  it('labels every kind and formats rupees', () => {
    expect(KIND_META.cash_sale.label).toBe('Cash sale')
    expect(KIND_META.purchase_order.plural).toBe('Purchase orders')
    expect(rupees(1234567)).toBe('₹12,34,567')
  })
})
