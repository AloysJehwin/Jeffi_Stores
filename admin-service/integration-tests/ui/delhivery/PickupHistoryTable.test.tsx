import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin } from '../_support'

const push = vi.fn()
let search = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/delhivery',
  useSearchParams: () => new URLSearchParams(search),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/ui/DatePicker', () => ({
  default: ({ value, onChange }: any) => <input aria-label="new pickup day" value={value} onChange={e => onChange(e.target.value)} />,
}))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, placeholder, disabled }: any) => (
    <select aria-label={placeholder ?? `sel:${options[0].label}`} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">--</option>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import PickupHistoryTable, { type Resched } from '@admin/app/(admin)/admin/delhivery/_components/PickupHistoryTable'
import PickupHistoryMobileList from '@admin/app/(admin)/admin/delhivery/_components/PickupHistoryMobileList'
import type { EligibleOrder, PickupRequest } from '@admin/app/(admin)/admin/delhivery/DelhiveryPageClient'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'

const pickup = (over: Partial<PickupRequest> = {}): PickupRequest => ({
  id: 'r1', pickup_id: 'DL-77', pickup_date: '2026-03-05', awb_count: 1, awbs: ['AWB900'], raw_response: null, pickup_status: 'pending', created_at: '2026-03-04T08:00:00Z', ...over,
})
const two = () => [pickup(), pickup({ id: 'r2', pickup_id: null, pickup_date: '2026-03-07', awb_count: 3, awbs: [], pickup_status: 'picked_up' })]
const eligible: EligibleOrder[] = [{ id: 'o1', order_number: 'ORD-1', awb_number: 'AWB111', status: 'processing', created_at: '2026-03-01T10:00:00Z', customer_name: 'Asha', city: 'Pune', state: 'MH', postal_code: '411001' }]
const STYLES = { pending: 'tone-pending', picked_up: 'tone-picked', failed: 'tone-failed' }
const OPTIONS = [
  { value: 'pending' as const, label: 'Pending' },
  { value: 'picked_up' as const, label: 'Picked up' },
  { value: 'failed' as const, label: 'Failed' },
]
const on = {
  setResched: vi.fn(),
  setAddAwbFor: vi.fn(),
  setAddAwbOrderId: vi.fn(),
  onDownloadLabels: vi.fn(),
  onRefresh: vi.fn(),
  onStatusChange: vi.fn(),
  onCancel: vi.fn(),
  onReschedule: vi.fn(),
  onAddAwb: vi.fn(),
}
const table = (rows: PickupRequest[], over: { canWrite?: boolean; resched?: Resched | null; addAwbFor?: string | null; addAwbOrderId?: string } = {}) => (
  <PickupHistoryTable
    rows={rows}
    carrierLabel="Delhivery"
    canWrite={over.canWrite ?? true}
    orders={eligible}
    statusStyles={STYLES}
    statusOptions={OPTIONS}
    downloadingId={null}
    refreshingId={null}
    updatingId={null}
    today="2026-03-04"
    resched={over.resched ?? null}
    addAwbFor={over.addAwbFor ?? null}
    addAwbOrderId={over.addAwbOrderId ?? ''}
    addAwbLoading={false}
    {...on}
  />
)
const realMedia = window.matchMedia
const media = (wide: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : !wide, media: q, addEventListener() {}, removeEventListener() {} })) as any
}
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const bodyRows = () => screen.getAllByRole('row').slice(1)
const chosen = (columns: string[], ui: ReactNode, meta: object[] = []) => <ListColumnsProvider initial={{ choices: { pickups: columns }, meta: { pickups: meta as any } }}>{ui}</ListColumnsProvider>

describe('PickupHistoryTable', () => {
  beforeEach(() => {
    push.mockClear()
    Object.values(on).forEach(f => f.mockClear())
    search = ''
    media(true)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ values: {} }) })))
  })
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('keeps the columns, their order and the Actions heading; a heading sorts under the pickups name', () => {
    render(asAdmin(table(two())))
    expect(heads()).toEqual(['Pickup Date', 'Delhivery ID', 'AWBs', 'Requested At', 'Status', 'Actions'])
    expect(screen.getByRole('columnheader', { name: 'Actions' }).querySelector('.sr-only')).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Requested At' })).toHaveClass('hidden', 'lg:table-cell')
    fireEvent.click(screen.getByRole('columnheader', { name: 'Pickup Date' }))
    expect(push).toHaveBeenLastCalledWith('/admin/delhivery?pickups.sort=pickup_date&pickups.dir=desc', { scroll: false })
    fireEvent.click(screen.getByRole('columnheader', { name: 'Delhivery ID' }))
    expect(push).toHaveBeenLastCalledWith('/admin/delhivery?pickups.sort=pickup_id&pickups.dir=asc', { scroll: false })
  })

  it('sorts the loaded pickups in memory and shows them 10 at a time', () => {
    search = 'pickups.sort=awbs&pickups.dir=desc'
    const rows = Array.from({ length: 12 }, (_, i) => pickup({ id: `r${i}`, pickup_id: `DL-${i}`, awb_count: i, awbs: [] }))
    render(asAdmin(table(rows)))
    expect(bodyRows()).toHaveLength(10)
    expect(within(bodyRows()[0]).getByText('DL-11')).toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '1–10 of 12 pickups').length).toBeGreaterThan(0)
  })

  it("shows each pickup's day, id or a dash, AWBs with their count and its status", () => {
    render(asAdmin(table(two())))
    const [first, second] = bodyRows()
    expect(within(first).getByText('DL-77')).toBeInTheDocument()
    expect(within(first).getByText('AWB900')).toBeInTheDocument()
    expect(within(first).getByText('(1)')).toBeInTheDocument()
    expect(within(first).getByText('pending')).toHaveClass('tone-pending')
    expect(within(second).getByText('—')).toBeInTheDocument()
    expect(within(second).getByText('picked up')).toHaveClass('tone-picked')
  })

  it('offers the actions a pickup allows, and only labels without write', () => {
    const { unmount } = render(asAdmin(table(two())))
    const [first, second] = bodyRows()
    fireEvent.click(within(first).getByRole('button', { name: 'Labels' }))
    expect(on.onDownloadLabels).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }))
    fireEvent.click(within(first).getByTitle('Poll AWB tracking for live pickup status'))
    expect(on.onRefresh).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }))
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }))
    expect(on.onCancel).toHaveBeenCalledWith('r1')
    fireEvent.click(within(first).getByRole('button', { name: 'Reschedule' }))
    expect(on.setResched).toHaveBeenCalledWith({ id: 'r1', date: '2026-03-05', slot: '14:00' })
    fireEvent.click(within(first).getByRole('button', { name: '+ Add AWB' }))
    expect(on.setAddAwbFor).toHaveBeenCalledWith('r1')
    fireEvent.change(within(first).getByLabelText('sel:Pending'), { target: { value: 'failed' } })
    expect(on.onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 'failed')
    // A picked-up pickup without AWBs has nothing left to do.
    expect(within(second).queryAllByRole('button')).toHaveLength(0)
    expect(within(second).queryByRole('combobox')).toBeNull()
    unmount()
    render(asAdmin(table(two(), { canWrite: false })))
    const [ro] = bodyRows()
    expect(within(ro).getByRole('button', { name: 'Labels' })).toBeInTheDocument()
    expect(within(ro).queryByRole('button', { name: 'Reschedule' })).toBeNull()
    expect(within(ro).queryByRole('combobox')).toBeNull()
  })

  it('opens the reschedule and add-AWB forms under their pickup', () => {
    render(asAdmin(table(two(), { resched: { id: 'r1', date: '2026-03-05', slot: '14:00' }, addAwbFor: 'r1', addAwbOrderId: 'o1' })))
    expect(bodyRows()).toHaveLength(3)
    expect(screen.getByLabelText('new pickup day')).toHaveValue('2026-03-05')
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule pickup' }))
    expect(on.onReschedule).toHaveBeenCalled()
    expect(screen.getByRole('option', { name: '#ORD-1 · AWB111 · Asha' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(on.onAddAwb).toHaveBeenCalledWith('r1')
  })

  it('shows the cards on a phone with their count, and the pending ones with reschedule and cancel', () => {
    media(false)
    render(asAdmin(table(two())))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByText((_, el) => el?.textContent === '2 pickups').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Open pickup DL-77' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(on.onCancel).toHaveBeenCalledWith('r1')
  })

  it('shows, hides and orders the chosen columns, and reads an extra one for the rows on screen', async () => {
    render(asAdmin(chosen(['status', 'pickup_date', '-pickup_id', '+warehouse'], table(two()), [{ key: 'warehouse', label: 'warehouse', format: 'text', sortable: true }])))
    expect(heads()).toEqual(['Status', 'Pickup Date', 'AWBs', 'Requested At', 'Warehouse', 'Actions'])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/admin/list-columns/values'))).toBe(true))
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('/api/admin/list-columns/values'))!
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ list: 'pickups', keys: ['warehouse'], ids: ['r1', 'r2'] })
  })
})

describe('PickupHistoryMobileList', () => {
  beforeEach(() => media(false))
  afterEach(() => {
    window.matchMedia = realMedia
  })

  it('opens the actions in place of the details: one sheet at a time', async () => {
    render(
      asAdmin(
        <PickupHistoryMobileList requests={[pickup()]} canWrite statusStyles={STYLES} statusOptions={OPTIONS} downloadingId={null} refreshingId={null} updatingId={null} onDownloadLabels={vi.fn()} onRefresh={vi.fn()} onStatusChange={vi.fn()} />
      )
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open pickup DL-77' }))
    expect(await screen.findByText('AWBs (1)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    expect(await screen.findByText('Download labels')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('AWBs (1)')).not.toBeInTheDocument())
  })
})
