import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/audit',
  useSearchParams: () => new URLSearchParams('source=security'),
}))
const actions = vi.hoisted(() => ({ loadAuditPage: vi.fn<(...a: any[]) => any>(), loadAuditEvent: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/app/(controller)/controller/audit/actions', () => actions)
const exportRows = vi.hoisted(() => ({ useExportRows: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/components/admin/export/export-rows', () => exportRows)

import AuditTimeline, { actionLabel, actionTone, showValue } from '@controller/app/(controller)/controller/audit/_components/AuditTimeline'
import type { AuditRow } from '@controller/lib/audit/queries'

const row = (n: number, over: Partial<AuditRow> = {}): AuditRow => ({
  id: `admin:00000000-0000-4000-8000-00000000000${n}`,
  source: 'admin',
  at: '2026-11-29T09:34:20.000Z',
  actor_kind: 'store_admin',
  actor: 'Asha Rao',
  actor_email: 'asha@jeffistores.in',
  action: 'update',
  entity_type: 'products',
  entity_id: `p-${n}`,
  tenant: 'platform',
  tenant_name: 'Platform (flagship)',
  summary: `Changed product ${n}`,
  fields: 'name, price',
  ip_masked: '10.1.x.x',
  ...over,
})

const props = { total: 3, capped: false, pageSize: 2, query: 'source=security&from=2026-11-23', windowDays: 7 }

beforeEach(() => {
  actions.loadAuditPage.mockReset()
  actions.loadAuditEvent.mockReset()
  exportRows.useExportRows.mockReset()
})

describe('AuditTimeline', () => {
  it('lists events with actor, action, summary, store and a masked IP', () => {
    render(<AuditTimeline {...props} rows={[row(1), row(2, { source: 'security', action: 'login', fields: null, tenant: 'acme', tenant_name: 'Acme', actor_email: null })]} />)
    expect(screen.getByText(/events in the last 7 days/)).toHaveTextContent('3 events in the last 7 days. Pick dates to look further back.')
    expect(screen.getByText('Changed product 1')).toBeInTheDocument()
    expect(screen.getAllByText('Asha Rao')).toHaveLength(2)
    expect(screen.getByText('asha@jeffistores.in')).toBeInTheDocument()
    expect(screen.getByText('Sign in')).toBeInTheDocument()
    expect(screen.getByText('Update')).toBeInTheDocument()
    expect(screen.getByText('2 fields')).toBeInTheDocument()
    // The store column (lg up) and the line under the actor (tablets).
    expect(screen.getAllByText('Platform')).toHaveLength(2)
    expect(screen.getAllByText('acme').map(e => e.closest('[title]')?.getAttribute('title'))).toEqual(['Acme', 'Acme'])
    expect(screen.getAllByText('10.1.x.x')).toHaveLength(2)
    expect(screen.getByText('Sign-in security')).toBeInTheDocument()
    expect(exportRows.useExportRows).toHaveBeenLastCalledWith('platform.audit', [row(1).id, row(2).id])
  })

  it('labels actors by identity, without repeating a label that is already the name', () => {
    render(
      <AuditTimeline
        {...props}
        rows={[
          row(1, { actor_kind: 'controller', actor: 'Dev One', actor_email: 'dev@jeffistores.in' }),
          row(2),
          row(3, { source: 'wallet', actor_kind: 'owner', actor: 'Store owner', actor_email: null }),
          row(4, { source: 'provisioning', actor_kind: 'system', actor: 'Provisioning', actor_email: null }),
          row(5, { source: 'wallet', actor_kind: 'system', actor: 'System', actor_email: null }),
        ]}
      />
    )
    expect(screen.getByText('Controller')).toBeInTheDocument()
    expect(screen.getByText('Store admin')).toBeInTheDocument()
    expect(screen.getAllByText('Store owner')).toHaveLength(1)
    expect(screen.getAllByText('System')).toHaveLength(2)
  })

  it('shows a capped count and an empty state that points at the dates', () => {
    const { rerender } = render(<AuditTimeline {...props} total={10_000} capped rows={[row(1)]} />)
    expect(screen.getByText(/events in the last/)).toHaveTextContent('10,000+ events')
    rerender(<AuditTimeline {...props} total={0} rows={[]} />)
    expect(screen.getByText('No events')).toBeInTheDocument()
    expect(screen.getByText(/Nothing matched in the last 7 days/)).toBeInTheDocument()
    rerender(<AuditTimeline {...props} total={0} rows={[]} windowDays={null} />)
    expect(screen.getByText('Nothing matched these filters.')).toBeInTheDocument()
  })

  it('expands a row inline to its diff, metadata and full IP, loading it once', async () => {
    actions.loadAuditEvent.mockResolvedValue({
      id: row(1).id,
      source: 'admin',
      diff: { price: { from: 100, to: 120 }, status: { from: 'draft', to: 'live', fromLabel: 'Draft', toLabel: 'Live' } },
      metadata: { op: 'edit', nested: { a: 1 } },
      ip: '10.1.2.3',
      user_agent: 'Mozilla/5.0',
    })
    render(<AuditTimeline {...props} rows={[row(1)]} />)
    const btn = screen.getByRole('button', { name: 'Show details' })
    fireEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(actions.loadAuditEvent).toHaveBeenCalledWith(row(1).id)
    await screen.findByText('10.1.2.3')
    const panel = document.getElementById(`audit-${row(1).id}`)!
    expect(within(panel).getByText('Price')).toBeInTheDocument()
    expect(within(panel).getByText('100')).toBeInTheDocument()
    expect(within(panel).getByText('120')).toBeInTheDocument()
    expect(within(panel).getByText('Draft')).toBeInTheDocument()
    expect(within(panel).getByText('Live')).toBeInTheDocument()
    expect(within(panel).getByText('edit')).toBeInTheDocument()
    expect(within(panel).getByText(/"a": 1/)).toBeInTheDocument()
    expect(within(panel).getByText('Mozilla/5.0')).toBeInTheDocument()
    expect(within(panel).getByText(row(1).id)).toBeInTheDocument()
    expect(within(panel).getByText(/Asha Rao \(asha@jeffistores.in\) · Store admin/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hide details' }))
    expect(document.getElementById(`audit-${row(1).id}`)).toBeNull()
    fireEvent.click(screen.getByText('Changed product 1'))
    await screen.findByText('10.1.2.3')
    expect(actions.loadAuditEvent).toHaveBeenCalledTimes(1)
  })

  it('shows an error with Retry, and a gone event', async () => {
    actions.loadAuditEvent.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(null)
    render(<AuditTimeline {...props} rows={[row(1)]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('timeout')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('This event is no longer available.')).toBeInTheDocument()
    expect(actions.loadAuditEvent).toHaveBeenCalledTimes(2)
  })

  it('says when an event has no field changes', async () => {
    actions.loadAuditEvent.mockResolvedValue({ id: row(1).id, source: 'wallet', diff: null, metadata: null, ip: null, user_agent: null })
    render(<AuditTimeline {...props} rows={[row(1, { source: 'wallet', actor_email: null })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(await screen.findByText('No field changes recorded.')).toBeInTheDocument()
  })

  it('loads the next page with the same query and appends it', async () => {
    actions.loadAuditPage.mockResolvedValue({ rows: [row(3)] })
    render(<AuditTimeline {...props} rows={[row(1), row(2)]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Changed product 3')).toBeInTheDocument()
    expect(actions.loadAuditPage).toHaveBeenCalledWith(props.query, 2)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull())
  })
})

describe('helpers', () => {
  it('labels and tones actions', () => {
    expect(actionLabel('step_error')).toBe('Step failed')
    expect(actionLabel('permission_change')).toBe('Permission change')
    expect(actionTone('delete')).toBe('red')
    expect(actionTone('step_error')).toBe('red')
    expect(actionTone('step_warning')).toBe('amber')
    expect(actionTone('approve')).toBe('green')
    expect(actionTone('step_ok')).toBe('green')
    expect(actionTone('update')).toBe('blue')
    expect(actionTone('feature')).toBe('muted')
  })

  it('shows values as text', () => {
    expect(showValue(null)).toBe('—')
    expect(showValue('')).toBe('—')
    expect(showValue(0)).toBe('0')
    expect(showValue(false)).toBe('false')
    expect(showValue({ a: 1 })).toBe('{"a":1}')
    expect(showValue('x', 'Label')).toBe('Label')
  })
})
