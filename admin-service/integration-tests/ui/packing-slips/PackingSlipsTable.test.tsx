import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/packing-slips',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import PackingSlipsTable from '@admin/app/(admin)/admin/packing-slips/_components/PackingSlipsTable'
import PackingSlipsMobileList from '@admin/app/(admin)/admin/packing-slips/_components/PackingSlipsMobileList'
import type { Order } from '@admin/app/(admin)/admin/packing-slips/PackingSlipsClient'
import type { DocKey } from '@admin/app/(admin)/admin/packing-slips/_components/order-documents'
import { ListColumnsProvider, useShownColumnKeys } from '@/components/admin/kit/own-columns'
import { PACKING_ENTITY } from '@/lib/filters/entities/packing-slips'

const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1', order_number: 'ORD-1', customer_name: 'Asha Rao', created_at: '2026-03-01T10:00:00Z', status: 'shipped', total_amount: 1999.5,
  invoice_number: 'INV-1', awb_number: 'AWB-1', ...over,
})
const two = () => [order(), order({ id: 'o2', order_number: 'ORD-2', customer_name: '', status: 'pending', total_amount: 50, invoice_number: null, awb_number: null })]
const listOf = (rows: Order[]) => ({ rows, loading: false, hasMore: false, loadingMore: false, total: rows.length, loadMore: vi.fn(), retry: vi.fn(), reload: vi.fn(), setRows: vi.fn() })
const onSelect = vi.fn()
const onToggleOne = vi.fn()
const onDownload = vi.fn()
const DOCS: DocKey[] = ['invoice', 'packing_slip', 'label']
const table = (rows: Order[], over: { filtered?: boolean; selected?: Set<string>; busy?: string | null } = {}) => (
  <PackingSlipsTable
    list={listOf(rows)}
    filtered={over.filtered ?? false}
    selected={over.selected ?? new Set()}
    onSelect={onSelect}
    onToggleOne={onToggleOne}
    statusColors={{ shipped: 'tone-shipped' }}
    statusLabel={s => s[0].toUpperCase() + s.slice(1)}
    docs={DOCS}
    busy={over.busy ?? null}
    setLabel="Invoice + Packing slip"
    several
    setReady={o => !!o.invoice_number}
    onDownload={onDownload}
  />
)
const realMedia = window.matchMedia
// The widest min-width the screen reaches: 1280 a computer, 800 a tablet, 375 a phone.
const screenAt = (px: number) => {
  window.matchMedia = ((q: string) => ({ matches: Number(/min-width:\s*(\d+)px/.exec(q)?.[1] ?? 0) <= px, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const chosen = (columns: string[], ui: ReactNode, meta: object[] = []) => <ListColumnsProvider initial={{ choices: { packing_slips: columns }, meta: { packing_slips: meta as any } }}>{ui}</ListColumnsProvider>

describe('PackingSlipsTable', () => {
  beforeEach(() => {
    push.mockClear()
    onSelect.mockClear()
    onToggleOne.mockClear()
    onDownload.mockClear()
    screenAt(1280)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: {} }) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the tick column, the columns, their order and the Documents heading, each sorted by the API', () => {
    render(asAdmin(table(two())))
    expect(heads()).toEqual(['', 'Order #', 'Customer', 'Date', 'Status', 'Total', 'Documents'])
    expect(screen.getByRole('columnheader', { name: 'Documents' }).querySelector('.sr-only')).toBeNull()
    const sorts: [string, string][] = [['Order #', 'order&dir=asc'], ['Customer', 'customer&dir=asc'], ['Date', 'created_at&dir=desc'], ['Status', 'status&dir=asc'], ['Total', 'total&dir=desc']]
    for (const [name, q] of sorts) {
      fireEvent.click(screen.getByRole('columnheader', { name }))
      expect(push).toHaveBeenLastCalledWith(`/admin/packing-slips?sort=${q}`, { scroll: false })
    }
  })

  it('links the order, writes a dash for no customer and shows the status and total as before', () => {
    render(asAdmin(table(two())))
    expect(screen.getByRole('link', { name: '#ORD-1' })).toHaveAttribute('href', expect.stringContaining('/admin/orders/o1/view'))
    const [, second] = screen.getAllByRole('row').slice(1)
    expect(within(second).getByText('—')).toBeInTheDocument()
    expect(screen.getByText('Shipped')).toHaveClass('tone-shipped')
    expect(screen.getByText('₹1,999.50')).toBeInTheDocument()
  })

  it("ticks every loaded order or one, through the page's own ticks", () => {
    const { rerender } = render(asAdmin(table(two())))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded orders' }))
    expect(onSelect).toHaveBeenLastCalledWith(new Set(['o1', 'o2']))
    rerender(asAdmin(table(two(), { selected: new Set(['o1', 'gone']) })))
    const ticks = screen.getAllByRole('checkbox')
    expect(ticks.map(c => (c as HTMLInputElement).checked)).toEqual([false, true, false])
    fireEvent.click(ticks[2])
    expect(onSelect).toHaveBeenLastCalledWith(new Set(['o1', 'gone', 'o2']))
  })

  it("downloads a row's documents one by one or as the chosen set, and holds what isn't there", () => {
    render(asAdmin(table(two(), { busy: 'o1:set' })))
    const [first, second] = screen.getAllByRole('row').slice(1)
    fireEvent.click(within(first).getByRole('button', { name: 'Invoice for #ORD-1' }))
    expect(onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'o1' }), ['invoice'])
    expect(within(first).getByRole('button', { name: 'Download chosen documents for #ORD-1' })).toBeDisabled()
    expect(within(second).getByRole('button', { name: 'Invoice for #ORD-2' })).toBeDisabled()
    expect(within(second).getByRole('button', { name: 'Shipping label for #ORD-2' })).toBeDisabled()
    fireEvent.click(within(second).getByRole('button', { name: 'Packing slip for #ORD-2' }))
    expect(onDownload).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'o2' }), ['packing_slip'])
  })

  it('says whether nothing is in the range or nothing matches the filters', () => {
    const { unmount } = render(asAdmin(table([])))
    expect(screen.getByText('No orders found for the selected date range.')).toBeInTheDocument()
    unmount()
    render(asAdmin(table([], { filtered: true })))
    expect(screen.getByText('No orders match the current filters.')).toBeInTheDocument()
  })

  it('shows the cards on a tablet too, as below lg before', () => {
    screenAt(800)
    render(asAdmin(table(two())))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '2 orders').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open order ORD-2' })).toBeInTheDocument()
  })

  it('shows, hides and orders the chosen columns, and reads an extra one for the rows on screen', async () => {
    render(asAdmin(chosen(['total', 'order', '-customer', '+awb'], table(two()), [{ key: 'awb', label: 'awb', format: 'text', sortable: true }])))
    expect(heads()).toEqual(['', 'Total', 'Order #', 'Date', 'Status', 'Tracking number', 'Documents'])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/admin/list-columns/values'))).toBe(true))
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ list: 'packing_slips', keys: ['awb'], ids: ['o1', 'o2'] })
  })

  it('keeps the tick on a phone card built from the chosen columns', () => {
    screenAt(375)
    render(asAdmin(chosen(['-customer'], table([order()], { selected: new Set(['o1']) }))))
    const card = document.querySelector('[data-own-card]') as HTMLElement
    expect(card).toBeTruthy()
    expect(card.querySelector('[data-own-field="created_at"]')).toBeTruthy()
    const tick = screen.getByRole('checkbox', { name: 'Select order ORD-1' })
    expect(tick).toBeChecked()
    fireEvent.click(tick)
    expect(onToggleOne).toHaveBeenCalledWith('o1')
  })

  it("hands the export the shown columns under the export's own names", () => {
    const Shown = () => <output data-testid="shown">{useShownColumnKeys('packing_slips')?.join(',')}</output>
    render(
      asAdmin(
        chosen(
          ['-status'],
          <>
            {table([order()])}
            <Shown />
          </>
        )
      )
    )
    const keys = screen.getByTestId('shown').textContent!.split(',')
    expect(keys).toEqual(['order_number', 'customer', 'created_at', 'total'])
    const exported = new Set(PACKING_ENTITY.export?.columns.map(c => c.key))
    expect(keys.filter(k => !exported.has(k))).toEqual([])
  })
})

describe('PackingSlipsMobileList', () => {
  beforeEach(() => screenAt(375))
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    render(asAdmin(<PackingSlipsMobileList orders={[order()]} statusColors={{}} statusLabel={s => s} selectedIds={new Set()} onToggleOne={vi.fn()} docs={DOCS} setLabel={null} setReady={() => true} onDownload={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: 'More actions: #ORD-1' }))
    expect(await screen.findByText('Date')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('View order')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Date')).not.toBeInTheDocument())
  })
})
