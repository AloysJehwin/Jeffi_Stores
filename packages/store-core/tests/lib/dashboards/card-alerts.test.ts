import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION } from '@/lib/region/store-region'

const db = vi.hoisted(() => ({ layouts: [] as unknown[], boards: [] as unknown[], states: [] as { admin_id: string; card_key: string; crossed: boolean; checked_at?: string }[] }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  queryMany: vi.fn(async (text: string) => {
    if (text.includes('FROM admin_widget_layouts')) return db.layouts
    if (text.includes('FROM analytics_dashboard_watchers')) return db.boards
    if (text.includes('FROM admin_card_alert_states')) return db.states
    if (text.includes('FROM admins'))
      return [
        { id: 'a1', role: 'admin', scopes: ['orders:read'] },
        { id: 'a2', role: 'staff', scopes: ['analytics:read'] },
      ]
    return []
  }),
}))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn(async () => true) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => INDIA_REGION) }))
vi.mock('@/lib/dashboards/run', () => ({ runWidgetQuery: vi.fn() }))
vi.mock('@/lib/auth/stored-scopes', () => ({ storedAdminScopes: vi.fn(async (_role: string, scopes: string[]) => [...scopes, 'from:plan']) }))

import { behind, checkCardAlerts, crosses, watchedCards } from '@/lib/dashboards/alerts'
import { runWidgetQuery } from '@/lib/dashboards/run'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { query } from '@/lib/shared/db'
import type { WidgetResult } from '@/lib/dashboards/types'

const tile = (alerts: unknown[], extra = {}) => ({ id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }], alerts, ...extra })
const layout = (widgets: unknown[], page?: string) => ({ v: 1, widgets, ...(page && { page }) })
const total = (v: number | null): WidgetResult => ({ kind: 'total', labels: [], from: '2026-11-29', to: '2026-12-28', series: [{ key: 's0', measure: 'orders.placed', label: '', format: 'count', better: 'up', total: v, compareTotal: null, values: [] }] })
const words = { name: () => 'Orders placed', title: (op: string, name: string, limit: string) => `${name} ${op} ${limit}`, message: (value: string) => `now ${value}` }
const RULE = { op: 'lt', value: 10, tone: 'red', notify: true }

beforeEach(() => {
  vi.clearAllMocks()
  db.layouts = [{ admin_id: 'a1', area_key: 'orders.overview.kpis', layout: layout([tile([RULE])], '/admin/orders') }]
  db.boards = []
  db.states = []
})

describe('card limits', () => {
  it('watches only rules marked to tell, on cards of the catalog with one number', () => {
    const w = watchedCards([
      { adminId: 'a1', where: 'orders.overview.kpis', link: '/admin', layout: layout([tile([RULE, { op: 'gt', value: 50, tone: 'green' }]), { id: 'b', builtin: 'i0', type: 'tile', w: 1, h: 1, alerts: [RULE] }, tile([RULE], { id: 'w2', type: 'line', h: 2 })], '/admin/orders') },
    ])
    expect(w.map((x) => x.key)).toEqual(['orders.overview.kpis:w1:lt:10'])
    expect(w[0].link).toBe('/admin/orders')
    expect(crosses({ op: 'lt', value: 10, tone: 'red' }, 4)).toBe(true)
    expect(crosses({ op: 'gt', value: 10, tone: 'red' }, 4)).toBe(false)
    expect(crosses({ op: 'lt', value: 10, tone: 'red' }, null)).toBe(false)
  })

  it("words an ads account's money in the account's currency", async () => {
    const r = total(4)
    vi.mocked(runWidgetQuery).mockResolvedValue({ ...r, currency: 'USD', series: [{ ...r.series[0], format: 'money' }] })
    await checkCardAlerts(words)
    expect(vi.mocked(createAdminNotification).mock.calls[0][0].title).toContain('$10')
  })

  it('tells the card owner once per crossing, as that owner sees the number', async () => {
    vi.mocked(runWidgetQuery).mockResolvedValue(total(4))
    expect(await checkCardAlerts(words)).toEqual({ checked: 1, sent: 1 })
    // Asked as the owner's session would be: the plan's say included.
    expect(vi.mocked(runWidgetQuery).mock.calls[0][1]).toEqual({ role: 'admin', scopes: ['orders:read', 'from:plan'] })
    const sent = vi.mocked(createAdminNotification).mock.calls[0][0]
    expect(sent).toMatchObject({ type: 'card_limit', recipientAdminId: 'a1', link: '/admin/orders', severity: 'warning', entityType: 'card', entityId: 'orders.overview.kpis:w1:lt:10', title: 'Orders placed lt 10', message: 'now 4' })
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['a1', 'orders.overview.kpis:w1:lt:10', true, 4])

    // Still under the limit on the next run: no second message.
    db.states = [{ admin_id: 'a1', card_key: 'orders.overview.kpis:w1:lt:10', crossed: true }]
    vi.mocked(createAdminNotification).mockClear()
    expect((await checkCardAlerts(words)).sent).toBe(0)

    // Back over it, then under again: one more.
    vi.mocked(runWidgetQuery).mockResolvedValue(total(20))
    await checkCardAlerts(words)
    expect(vi.mocked(query).mock.calls.at(-1)?.[1]).toEqual(['a1', 'orders.overview.kpis:w1:lt:10', false, 20])
    db.states = [{ admin_id: 'a1', card_key: 'orders.overview.kpis:w1:lt:10', crossed: false }]
    vi.mocked(runWidgetQuery).mockResolvedValue(total(3))
    expect((await checkCardAlerts(words)).sent).toBe(1)
  })

  it('tries a message again when it could not go out, and checks the longest unchecked cards first', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runWidgetQuery).mockResolvedValue(total(4))
    vi.mocked(createAdminNotification).mockRejectedValueOnce(new Error('down'))
    expect(await checkCardAlerts(words)).toEqual({ checked: 1, sent: 0 })
    // Only checked: not marked as crossed.
    expect(vi.mocked(query).mock.calls.map((c) => c[1])).toEqual([['a1', 'orders.overview.kpis:w1:lt:10']])
    expect((await checkCardAlerts(words)).sent).toBe(1)

    db.layouts = [{ admin_id: 'a1', area_key: 'orders.overview.kpis', layout: layout([tile([RULE]), tile([RULE], { id: 'w2' })]) }]
    db.states = [{ admin_id: 'a1', card_key: 'orders.overview.kpis:w1:lt:10', crossed: false, checked_at: '2026-12-28T10:00:00Z' }]
    vi.mocked(query).mockClear()
    await checkCardAlerts(words)
    expect(vi.mocked(query).mock.calls.map((c) => (c[1] as unknown[])[1])).toEqual(['orders.overview.kpis:w2:lt:10', 'orders.overview.kpis:w1:lt:10'])
  })

  it('counts a message as told only when it was kept', async () => {
    vi.mocked(runWidgetQuery).mockResolvedValue(total(4))
    vi.mocked(createAdminNotification).mockResolvedValueOnce(false)
    expect(await checkCardAlerts(words)).toEqual({ checked: 1, sent: 0 })
    expect(vi.mocked(query).mock.calls.some((c) => (c[1] as unknown[]).includes(true))).toBe(false)
    expect((await checkCardAlerts(words)).sent).toBe(1)
  })

  it('puts a card that fails behind the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runWidgetQuery).mockRejectedValueOnce(new Error('forbidden'))
    await checkCardAlerts(words)
    expect(vi.mocked(query).mock.calls[0]).toEqual([expect.stringContaining('checked_at = now()'), ['a1', 'orders.overview.kpis:w1:lt:10']])
  })

  it("keeps a rule's state when another rule of the card goes", () => {
    const keys = (rules: unknown[]) => watchedCards([{ adminId: 'a1', where: 'k.kpis', link: '/admin', layout: layout([tile(rules)]) }]).map((w) => w.key)
    const other = { op: 'gt', value: 50, tone: 'green', notify: true }
    expect(keys([other, RULE])).toEqual(['k.kpis:w1:gt:50', 'k.kpis:w1:lt:10'])
    expect(keys([RULE])).toEqual(['k.kpis:w1:lt:10'])
  })

  it('says nothing on a "below" limit until three quarters of a running period are behind', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      db.layouts = [{ admin_id: 'a1', area_key: 'orders.overview.kpis', layout: layout([tile([RULE], { range: { kind: 'preset', preset: 'today' } })]) }]
      vi.mocked(runWidgetQuery).mockResolvedValue(total(0))
      vi.setSystemTime(new Date('2026-12-29T00:30:00+05:30'))
      expect((await checkCardAlerts(words)).sent).toBe(0)
      expect(runWidgetQuery).not.toHaveBeenCalled()
      // A crossing of the day before is over.
      expect(vi.mocked(query).mock.calls[0][1]).toEqual(['a1', 'orders.overview.kpis:w1:lt:10', false, null])
      vi.setSystemTime(new Date('2026-12-29T19:00:00+05:30'))
      expect((await checkCardAlerts(words)).sent).toBe(1)
    } finally {
      vi.useRealTimers()
    }
    expect(behind('2026-12-01', '2026-12-31', '2026-12-29', 12)).toBeCloseTo(28.5 / 31)
    expect(behind('2026-11-29', '2026-12-28', '2026-12-29', 1)).toBe(1)
  })

  it('skips a card its owner may no longer read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runWidgetQuery).mockRejectedValueOnce(new Error('forbidden'))
    expect(await checkCardAlerts(words)).toEqual({ checked: 1, sent: 0 })
  })

  it('tells on a board the one who asked, as they may see the card, not its owner', async () => {
    db.layouts = []
    // The owner's own "Tell me" in the board itself counts for nobody: the server keeps who asked.
    const { notify: _, ...plain } = RULE
    db.boards = [{ admin_id: 'a2', id: 'd1', area_key: 'orders.overview.kpis', layout: layout([tile([plain]), tile([RULE], { id: 'w2' })]), settings: {}, asked: ['w1|lt:10'] }]
    vi.mocked(runWidgetQuery).mockResolvedValue(total(1))
    expect(await checkCardAlerts(words)).toEqual({ checked: 1, sent: 1 })
    expect(vi.mocked(runWidgetQuery).mock.calls[0][1]).toEqual({ role: 'staff', scopes: ['analytics:read', 'from:plan'] })
    expect(vi.mocked(createAdminNotification).mock.calls[0][0]).toMatchObject({ recipientAdminId: 'a2', link: '/admin', entityId: 'd1:w1:lt:10' })
  })

  it("holds a dashboard's card to the dashboard's own dates and filters", async () => {
    db.layouts = []
    const paid = { dim: 'status', op: 'is', values: ['paid'] }
    db.boards = [{ admin_id: 'a1', id: 'd1', area_key: null, layout: layout([tile([RULE])]), settings: { range: { kind: 'preset', preset: '7d' }, filters: [paid] }, asked: ['w1|lt:10'] }]
    vi.mocked(runWidgetQuery).mockResolvedValue(total(1))
    await checkCardAlerts(words)
    const q = vi.mocked(runWidgetQuery).mock.calls[0][0] as { from: string; to: string; filters: unknown }
    expect([q.from, q.filters]).toEqual([expect.any(String), [paid]])
    expect((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000).toBe(6)
    expect(vi.mocked(createAdminNotification).mock.calls[0][0]).toMatchObject({ link: '/admin/analytics' })
  })
})
