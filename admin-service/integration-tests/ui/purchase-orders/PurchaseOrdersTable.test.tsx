import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/purchase-orders',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/RowActions', () => ({
  default: ({ actions }: any) => (
    <div>
      {actions.filter((a: any) => !a.hidden).map((a: any) => (
        <button key={a.key} onClick={() => a.onSelect?.()}>{a.label ?? a.key}</button>
      ))}
    </div>
  ),
}))

import PurchaseOrdersTable from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersTable'
import PurchaseOrdersMobileList from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersMobileList'
import type { PO } from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersTab'
import { ListColumnsProvider, useShownColumnKeys } from '@/components/admin/kit/own-columns'
import { useExportRowsSnapshot } from '@/components/admin/export/export-rows'
import { PURCHASE_ORDERS_ENTITY } from '@jeffi/list-filters'

const order = (over: Partial<PO> = {}): PO => ({
  id: 'p1', po_number: 'PO-1', supplier_id: 's1', supplier_name: 'Paper Mill', supplier_email: 'mill@x.test', status: 'sent',
  order_date: '2026-12-01', expected_date: '2026-12-10', item_count: 3, total_amount: '1500.00', ...over,
})
const listOf = (rows: PO[]) => ({ rows, loading: false, hasMore: false, loadingMore: false, total: rows.length, loadMore: vi.fn(), retry: vi.fn(), reload: vi.fn(), setRows: vi.fn() })
const onView = vi.fn()
const statusMap = { sent: { label: 'Sent', tone: 'blue' }, draft: { label: 'Draft', tone: 'gray' } } as any
const table = (rows: PO[], filtered = false) => (
  <PurchaseOrdersTable
    list={listOf(rows)}
    filtered={filtered}
    statusMap={statusMap}
    money={n => `₹${n}`}
    date={s => s}
    storeDay="2026-12-15"
    rowActions={po => [{ key: 'view', label: `View ${po.po_number}`, onSelect: () => onView(po.id) }]}
    sendingEmailId={null}
    onView={onView}
    onSend={vi.fn()}
    onReceive={vi.fn()}
    onSendEmail={vi.fn()}
    onCancel={vi.fn()}
  />
)
const realMedia = window.matchMedia
const media = (wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : q.includes('max-width') ? !wide : false, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const chosen = (columns: string[], ui: ReactNode, meta: object[] = []) => <ListColumnsProvider initial={{ choices: { 'purchase-orders': columns }, meta: { 'purchase-orders': meta as any } }}>{ui}</ListColumnsProvider>

describe('PurchaseOrdersTable', () => {
  beforeEach(() => {
    push.mockClear()
    onView.mockClear()
    media(true)
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: {} }) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the columns, their order and the Actions heading, each sorted by the API', () => {
    render(asAdmin(table([order()])))
    expect(document.querySelector('[data-tour="purchaseOrders.table"] table')).toBeTruthy()
    expect(heads()).toEqual(['PO #', 'Supplier', 'Date', 'Expected', 'Items', 'Total', 'Status', 'Actions'])
    expect(screen.getByRole('columnheader', { name: 'Actions' }).querySelector('.sr-only')).toBeNull()
    const sorts: [string, string][] = [['PO #', 'po_number&dir=asc'], ['Supplier', 'supplier&dir=asc'], ['Date', 'date&dir=desc'], ['Expected', 'expected&dir=desc'], ['Items', 'items&dir=desc'], ['Total', 'total&dir=desc'], ['Status', 'status&dir=asc']]
    for (const [name, q] of sorts) {
      fireEvent.click(screen.getByRole('columnheader', { name }))
      expect(push).toHaveBeenLastCalledWith(`/admin/purchase-orders?sort=${q}`, { scroll: false })
    }
  })

  it('opens an order from its number, links the supplier, marks a late one, and leaves the row itself alone', () => {
    render(asAdmin(table([order()])))
    expect(screen.getByRole('link', { name: 'Paper Mill' })).toHaveAttribute('href', expect.stringContaining('/admin/suppliers/s1/view'))
    expect(screen.getByText('5d late')).toBeInTheDocument()
    fireEvent.click(screen.getByText('₹1500'))
    expect(onView).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'PO-1' }))
    expect(onView).toHaveBeenCalledWith('p1')
  })

  it('says whether nothing exists or nothing matches the filters', () => {
    const { unmount } = render(asAdmin(table([])))
    expect(screen.getByText('No purchase orders yet')).toBeInTheDocument()
    unmount()
    render(asAdmin(table([], true)))
    expect(screen.getByText('No purchase orders match your filters')).toBeInTheDocument()
  })

  it('hands the export the orders on screen, as the tab did', () => {
    const Probe = () => <output data-testid="rows">{JSON.stringify(useExportRowsSnapshot('purchase-orders'))}</output>
    render(
      asAdmin(
        <>
          {table([order(), order({ id: 'p2', po_number: 'PO-2' })])}
          <Probe />
        </>
      )
    )
    expect(JSON.parse(screen.getByTestId('rows').textContent!)).toEqual({ page: ['p1', 'p2'] })
  })

  it('on a phone lists cards under the count and the sort, not the table', () => {
    media(false)
    render(asAdmin(table([order(), order({ id: 'p2', po_number: 'PO-2', supplier_name: 'Ink Co' })])))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '2 purchase orders').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Open PO-2' })).toBeInTheDocument()
  })

  it('shows, hides and orders the chosen columns, and reads an extra one for the rows on screen', async () => {
    render(asAdmin(chosen(['total', 'po_number', '-items', '+tax'], table([order()]), [{ key: 'tax', label: 'tax', format: 'money', sortable: true }])))
    expect(heads()).toEqual(['Total', 'PO #', 'Supplier', 'Date', 'Expected', 'Status', 'Tax', 'Actions'])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/admin/list-columns/values'))).toBe(true))
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ list: 'purchase-orders', keys: ['tax'], ids: ['p1'] })
  })

  it('builds a phone card from the chosen columns once there is a choice', () => {
    media(false)
    render(asAdmin(chosen(['-supplier'], table([order()]))))
    const card = document.querySelector('[data-own-card]') as HTMLElement
    expect(card).toBeTruthy()
    expect(within(card).getByText('PO-1')).toBeInTheDocument()
    expect(within(card).queryByText('Paper Mill')).not.toBeInTheDocument()
    expect(card.querySelector('[data-own-field="order_date"]')?.textContent).toContain('2026-12-01')
  })

  it("hands the export the shown columns under the export's own names", () => {
    const Shown = () => <output data-testid="shown">{useShownColumnKeys('purchase-orders')?.join(',')}</output>
    render(
      asAdmin(
        chosen(
          ['-items'],
          <>
            {table([order()])}
            <Shown />
          </>
        )
      )
    )
    const keys = screen.getByTestId('shown').textContent!.split(',')
    expect(keys).toEqual(['po_number', 'supplier', 'order_date', 'expected_date', 'total', 'status'])
    const exported = new Set(PURCHASE_ORDERS_ENTITY.export?.columns.map(c => c.key))
    expect(keys.filter(k => !exported.has(k))).toEqual([])
  })
})

describe('PurchaseOrdersMobileList', () => {
  beforeEach(() => media(false))
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    const none = vi.fn()
    render(asAdmin(<PurchaseOrdersMobileList pos={[order()]} statusBadge={{}} sendingEmailId={null} onView={none} onSend={none} onReceive={none} onSendEmail={none} onCancel={none} />))
    fireEvent.click(screen.getByRole('button', { name: 'Open PO-1' }))
    expect(await screen.findByText('Order date')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('View purchase order')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Order date')).not.toBeInTheDocument())
  })
})
