import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ cp: vi.fn(), op: vi.fn(), startRun: vi.fn(), upsert: vi.fn(), tenant: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.cp }) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.op }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: h.startRun }))
vi.mock('@controller/lib/outreach/owners/contacts', () => ({ upsertOwnerContact: h.upsert, findTenant: h.tenant }))

import {
  COOLDOWN_DAYS, daysFor, findOwnerEventCandidates, istDay, ownerEventData, sourceRefFor, startOwnerEventRuns,
} from '@controller/lib/outreach/owners/triggers'
import { OWNER_TRIGGER_EVENTS } from '@controller/lib/outreach/workflows/node-manifest'

const NOW = new Date('2026-12-02T10:00:00Z')
const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'
const O1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const O2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const graph = (event: string, extra: Record<string, unknown> = {}) => ({
  nodes: [{ id: 'start', type: 'trigger.event', config: { event, ...extra }, position: { x: 0, y: 0 } }],
  edges: [],
})
const wfRow = (id: string, event: string, extra: Record<string, unknown> = {}) => ({ id, slug: `wf-${id}`, version_graph: graph(event, extra) })
const row = (tenant: string, owner: string, extra: Record<string, unknown> = {}) => ({ tenant_id: tenant, owner_id: owner, store_name: `Store ${tenant.slice(0, 2)}`, ...extra })

/** The outreach pool answers the workflow list, then each workflow's recent-runs query. */
function outreachAnswers(workflows: unknown[], recent: Record<string, string[]> = {}) {
  h.op.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes('FROM workflows w')) return { rows: workflows }
    if (sql.includes('FROM workflow_runs')) return { rows: (recent[String(params[0])] ?? []).map(tenant_id => ({ tenant_id })) }
    return { rows: [] }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  h.cp.mockResolvedValue({ rows: [] })
  h.upsert.mockImplementation(async ({ tenantId }: { tenantId: string }) => ({ ok: true, contact: { id: `contact-${tenantId}`, phone: '+919876543210', owner_name: 'Asha' } }))
  h.tenant.mockImplementation(async (id: string) => ({ id, name: `Store ${id.slice(0, 2)}`, slug: `store-${id.slice(0, 2)}` }))
  h.startRun.mockImplementation(async () => ({ run: { id: 'r' } }))
})

describe('owner event helpers', () => {
  it('uses the workflow days, else the event default, and clamps junk', () => {
    expect(daysFor('trial.ending', undefined)).toBe(3)
    expect(daysFor('trial.ending', { days: 5 })).toBe(5)
    expect(daysFor('trial.ending', { days: '7' })).toBe(7)
    expect(daysFor('trial.ending', { days: 0 })).toBe(3)
    expect(daysFor('trial.ending', { days: 'x' })).toBe(3)
    expect(daysFor('store.inactive', {})).toBe(30)
    expect(daysFor('trial.ending', { days: 9999 })).toBe(365)
    expect(daysFor('wallet.low', {})).toBe(1)
  })

  it('days by the IST calendar and a source ref per workflow event, store and day', () => {
    expect(istDay(new Date('2026-12-02T19:00:00Z'))).toBe('2026-12-03')
    expect(istDay(new Date('2026-12-02T10:00:00Z'))).toBe('2026-12-02')
    expect(sourceRefFor('wallet.low', T1, NOW)).toBe(`owner:wallet.low:${T1}:2026-12-02`)
    expect(sourceRefFor('wallet.low', T1, NOW)).not.toBe(sourceRefFor('wallet.low', T2, NOW))
  })

  it('has a cooldown for every event', () => {
    for (const e of OWNER_TRIGGER_EVENTS) expect(COOLDOWN_DAYS[e.value]).toBeGreaterThanOrEqual(1)
  })
})

describe('findOwnerEventCandidates: selection', () => {
  it('trial.ending looks at trial billing lines ending inside the window and reports the days left', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { trial_ends_at: new Date('2026-12-04T10:00:00Z'), line_kind: 'showcase_site' })] })
    const out = await findOwnerEventCandidates('trial.ending', 3, NOW)
    const [sql, params] = h.cp.mock.calls[0]
    expect(sql).toContain('billing_lines')
    expect(sql).toContain("bl.status = 'trial'")
    expect(params[0]).toEqual(NOW)
    expect(params[1]).toEqual(new Date('2026-12-05T10:00:00Z'))
    expect(out).toEqual([{ tenantId: T1, ownerId: O1, storeName: 'Store 11', data: { trial_ends_at: '2026-12-04T10:00:00.000Z', days_left: 2, line_kind: 'showcase_site' } }])
  })

  it('wallet.low compares the balance to the minimum and skips unlimited wallets', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { balance: '120.50', min_balance: '500.00' })] })
    const out = await findOwnerEventCandidates('wallet.low', 1, NOW)
    const sql = h.cp.mock.calls[0][0] as string
    expect(sql).toContain('tenant_wallets')
    expect(sql).toContain('w.balance < w.min_balance')
    expect(sql).toContain('NOT w.unlimited')
    expect(out[0].data).toEqual({ balance: 120.5, min_balance: 500 })
  })

  it('kyb.pending and kyb.rejected read tenant_kyc by status', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { since: new Date('2026-11-28T00:00:00Z') })] }).mockResolvedValueOnce({ rows: [row(T2, O2, { reason: 'PAN is blurred' })] })
    const pending = await findOwnerEventCandidates('kyb.pending', 2, NOW)
    const rejected = await findOwnerEventCandidates('kyb.rejected', 1, NOW)
    expect(h.cp.mock.calls[0][0]).toContain("k.status = 'pending'")
    expect(h.cp.mock.calls[0][1][0]).toEqual(new Date('2026-11-30T10:00:00Z'))
    expect(h.cp.mock.calls[1][0]).toContain("k.status = 'rejected'")
    expect(pending[0].data).toEqual({ since: '2026-11-28T00:00:00.000Z' })
    expect(rejected[0].data).toEqual({ reason: 'PAN is blurred' })
  })

  it('setup.stalled needs a store that is old enough and missing verification or a payout account', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { missing_kyb: true, missing_bank: false })] })
    const out = await findOwnerEventCandidates('setup.stalled', 3, NOW)
    const [sql, params] = h.cp.mock.calls[0]
    expect(sql).toContain('tenant_bank_accounts')
    expect(sql).toContain("t.status = 'active'")
    expect(params[0]).toEqual(new Date('2026-11-29T10:00:00Z'))
    expect(out[0].data).toEqual({ missing: ['verification'] })
  })

  it('store.inactive is no payment on the store in the window', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { last_order_at: null })] })
    const out = await findOwnerEventCandidates('store.inactive', 30, NOW)
    const [sql, params] = h.cp.mock.calls[0]
    expect(sql).toContain('tenant_transactions')
    expect(sql).toContain('NOT EXISTS')
    expect(params[0]).toEqual(new Date('2026-11-02T10:00:00Z'))
    expect(out[0].data).toEqual({ last_order_at: null, days: 30 })
  })

  it('whatsapp.unlinked is no active customer WhatsApp sender', async () => {
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1)] })
    const out = await findOwnerEventCandidates('whatsapp.unlinked', 3, NOW)
    const sql = h.cp.mock.calls[0][0] as string
    expect(sql).toContain('tenant_messaging_senders')
    expect(sql).toContain("s.channel = 'whatsapp'")
    expect(sql).toContain("s.audience = 'customer'")
    expect(sql).toContain("s.status = 'active'")
    expect(out).toEqual([{ tenantId: T1, ownerId: O1, storeName: 'Store 11', data: {} }])
  })

  it('every selection is for one verified owner per live store and never the flagship', async () => {
    h.cp.mockResolvedValue({ rows: [] })
    for (const e of OWNER_TRIGGER_EVENTS) await findOwnerEventCandidates(e.value, 3, NOW)
    for (const [sql] of h.cp.mock.calls) {
      expect(sql).toContain("t.kind = 'store'")
      expect(sql).toContain('phone_verified_at IS NOT NULL')
      expect(sql).toContain('LIMIT')
    }
  })
})

describe('ownerEventData', () => {
  const cand = (data: Record<string, unknown>) => ({ tenantId: T1, ownerId: O1, storeName: 'Store 11', data })
  const contact = { phone: '+919876543210', owner_name: null }

  it('emits plain input fields, days_left from the event and amount from the balance', () => {
    expect(ownerEventData('trial.ending', cand({ days_left: 2, trial_ends_at: 'x' }), contact, null)).toMatchObject({ phone: '+919876543210', owner_name: null, store_name: 'Store 11', store_slug: null, tenant_id: T1, days_left: 2, trial_ends_at: 'x' })
    const w = ownerEventData('wallet.low', cand({ balance: 5 }), contact, 'acme')
    expect(w).toMatchObject({ amount: 5, store_slug: 'acme' })
    expect(w).not.toHaveProperty('days_left')
  })

  it('every field of the fixed owner schema is a key a run can carry', async () => {
    const { eventInputs } = await import('@controller/lib/outreach/workflows/trigger-inputs')
    const data = ownerEventData('trial.ending', cand({ days_left: 1, balance: 2 }), contact, 's')
    for (const i of eventInputs('trial.ending')) expect(data).toHaveProperty(i.name)
  })
})

describe('startOwnerEventRuns', () => {
  it('starts a run per store with the owner contact, a day-scoped source ref and the trigger data', async () => {
    outreachAnswers([wfRow('w1', 'wallet.low')])
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1, { balance: 10, min_balance: 100 }), row(T2, O2, { balance: 0, min_balance: 100 })] })
    const sum = await startOwnerEventRuns(NOW)
    expect(sum).toEqual({ workflows: 1, candidates: 2, started: 2, skipped: 0 })
    expect(h.upsert).toHaveBeenCalledWith({ ownerId: O1, tenantId: T1 })
    expect(h.startRun).toHaveBeenCalledTimes(2)
    expect(h.startRun).toHaveBeenNthCalledWith(1, {
      workflowId: 'w1',
      subject: { type: 'contact', id: `contact-${T1}` },
      source: 'event',
      sourceRef: `owner:wallet.low:${T1}:2026-12-02`,
      triggerData: {
        event: 'wallet.low', balance: 10, min_balance: 100,
        phone: '+919876543210', owner_name: 'Asha', store_name: 'Store 11', store_slug: 'store-11', tenant_id: T1, amount: 10,
        tenant: T1, owner: O1, store: 'Store 11',
      },
      advance: true,
    })
  })

  it('only reads active workflows with an owner event and takes the days from the trigger', async () => {
    outreachAnswers([wfRow('w1', 'trial.ending', { days: 5 }), wfRow('w2', 'order.delivered'), { id: 'w3', slug: 'manual', version_graph: { nodes: [{ id: 's', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] } }])
    const sum = await startOwnerEventRuns(NOW)
    expect(sum.workflows).toBe(1)
    expect(h.op.mock.calls[0][0]).not.toContain('audience')
    expect(h.op.mock.calls[0][0]).toContain("w.status = 'active'")
    expect(h.cp.mock.calls[0][1][1]).toEqual(new Date('2026-12-07T10:00:00Z'))
  })

  it('does not start a store again inside the cooldown of its workflow and event', async () => {
    outreachAnswers([wfRow('w1', 'wallet.low')], { w1: [T1] })
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1), row(T2, O2)] })
    const sum = await startOwnerEventRuns(NOW)
    expect(sum).toMatchObject({ candidates: 2, started: 1, skipped: 0 })
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(h.startRun.mock.calls[0][0].subject.id).toBe(`contact-${T2}`)
    const recent = h.op.mock.calls.find(c => String(c[0]).includes('FROM workflow_runs'))!
    expect(recent[1][0]).toBe('w1')
    expect(recent[1][1]).toBe('owner:wallet.low:%')
    expect(recent[1][2]).toEqual(new Date(NOW.getTime() - COOLDOWN_DAYS['wallet.low'] * 86_400_000))
  })

  it('a second tick the same day starts nothing: the cooldown holds and the source ref is the same', async () => {
    outreachAnswers([wfRow('w1', 'wallet.low')])
    h.cp.mockResolvedValue({ rows: [row(T1, O1)] })
    await startOwnerEventRuns(NOW)
    const first = h.startRun.mock.calls[0][0].sourceRef
    h.startRun.mockResolvedValue({ skipped: 'duplicate_or_open' })
    outreachAnswers([wfRow('w1', 'wallet.low')], { w1: [T1] })
    const again = await startOwnerEventRuns(new Date(NOW.getTime() + 600_000))
    expect(again.started).toBe(0)
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(sourceRefFor('wallet.low', T1, new Date(NOW.getTime() + 600_000))).toBe(first)
  })

  it('counts a store with no usable owner phone, or a refused run, as skipped', async () => {
    outreachAnswers([wfRow('w1', 'whatsapp.unlinked')])
    h.cp.mockResolvedValueOnce({ rows: [row(T1, O1), row(T2, O2)] })
    h.upsert.mockResolvedValueOnce({ ok: false, reason: 'no_verified_phone' })
    h.startRun.mockResolvedValueOnce({ skipped: 'opted_out' })
    const sum = await startOwnerEventRuns(NOW)
    expect(sum).toMatchObject({ candidates: 2, started: 0, skipped: 2 })
  })

  it('two workflows on the same event share one selection but keep their own cooldowns', async () => {
    outreachAnswers([wfRow('w1', 'kyb.rejected'), wfRow('w2', 'kyb.rejected')], { w1: [T1] })
    h.cp.mockResolvedValue({ rows: [row(T1, O1)] })
    const sum = await startOwnerEventRuns(NOW)
    expect(h.cp).toHaveBeenCalledTimes(1)
    expect(sum).toMatchObject({ workflows: 2, started: 1 })
    expect(h.startRun.mock.calls[0][0].workflowId).toBe('w2')
  })

  it('a failing event poll never stops the other workflows', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    outreachAnswers([wfRow('w1', 'wallet.low'), wfRow('w2', 'whatsapp.unlinked')])
    h.cp.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce({ rows: [row(T2, O2)] })
    const sum = await startOwnerEventRuns(NOW)
    expect(sum).toMatchObject({ workflows: 2, started: 1 })
    expect(h.startRun.mock.calls[0][0].workflowId).toBe('w2')
    err.mockRestore()
  })

  it('starts at most fifty runs per workflow and advances the first few inline', async () => {
    outreachAnswers([wfRow('w1', 'whatsapp.unlinked')])
    h.cp.mockResolvedValueOnce({ rows: Array.from({ length: 80 }, (_, i) => row(`${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`, O1)) })
    const sum = await startOwnerEventRuns(NOW)
    expect(sum.started).toBe(50)
    const inline = h.startRun.mock.calls.filter(c => c[0].advance).length
    expect(inline).toBe(10)
  })
})
