import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  moved: false,
  asked: [] as { dashboard_id: string; card_id: string; rule: string }[],
  calls: [] as { text: string; values: unknown[] }[],
  layouts: [] as { area_key: string; admin_id: string | null; layout: unknown }[],
}))
vi.mock('@/lib/shared/db', () => {
  const query = vi.fn(async (text: string, values: unknown[]) => {
    db.calls.push({ text, values })
    if (text.startsWith('UPDATE analytics_dashboards')) return { rows: db.moved ? [] : [{ id: 'd1' }] }
    return { rows: [] }
  })
  return {
    query,
    queryMany: vi.fn(async (text: string) => (text.includes('FROM analytics_dashboard_watchers') ? db.asked : text.includes('FROM admin_widget_layouts') ? db.layouts : [])),
    queryOne: vi.fn(async (text: string, values: unknown[]) => {
      db.calls.push({ text, values })
      if (text.includes('FROM admin_widget_layouts')) return db.layouts.find((l) => !l.admin_id) ?? null
      return text.includes('FROM analytics_dashboards d') ? db.row : null
    }),
    withTransaction: vi.fn(async (fn: (client: { query: typeof query }) => unknown) => fn({ query })),
  }
})

import { getDashboard, getLayouts, publishLayout, saveLayout, updateDashboard } from '@/lib/dashboards/store'

const read = new Date('2026-12-29T10:00:00.123Z')
const layout = { v: 1 as const, widgets: [] }
const updates = () => db.calls.filter((c) => c.text.startsWith('UPDATE'))

beforeEach(() => {
  db.calls = []
  db.moved = false
  db.asked = []
  db.layouts = []
  db.row = { id: 'd1', owner_id: 'a1', owner_name: 'A', name: 'Board', description: '', layout, settings: {}, template_key: null, team_access: 'edit', share_access: null, area_key: 'orders.overview.kpis', updated_at: read }
})

describe('a board two people change', () => {
  it('saves over the version the editor read', async () => {
    expect(await updateDashboard('d1', 'a2', { layout, updatedAt: read.toISOString() })).toBe('ok')
    expect(updates()[0].text).toContain("date_trunc('milliseconds', updated_at) = $")
    expect(updates()[0].values).toContain(read.toISOString())
  })

  it('refuses a save over an older version, also when two come at once', async () => {
    expect(await updateDashboard('d1', 'a2', { layout, updatedAt: '2026-12-29T09:59:00.000Z' })).toBe('conflict')
    expect(updates()).toEqual([])
    db.moved = true
    expect(await updateDashboard('d1', 'a2', { layout, updatedAt: read.toISOString() })).toBe('conflict')
  })

  it('checks nothing for a change without a version (a name, who sees it)', async () => {
    expect(await updateDashboard('d1', 'a1', { name: 'New' })).toBe('ok')
    expect(updates()[0].text).not.toContain('date_trunc')
    db.moved = true
    expect(await updateDashboard('d1', 'a1', { name: 'Newer' })).toBe('not_found')
  })
})

describe('what a saved card may show', () => {
  it('drops a running total of an average and a number of groups on a line', async () => {
    await saveLayout('a1', 'orders.overview.kpis', {
      v: 1,
      widgets: [
        { id: 'w1', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.aov' }], calc: 'cum', limit: 5 },
        { id: 'w2', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }], calc: 'cum' },
      ],
    })
    const saved = JSON.parse(String(db.calls[0].values[2]))
    expect([saved.widgets[0].calc, saved.widgets[0].limit]).toEqual([undefined, undefined])
    expect(saved.widgets[1].calc).toBe('cum')
  })
})

describe('"Tell me" on a board', () => {
  const LT = { op: 'lt' as const, value: 10, tone: 'red' as const }
  const GT = { op: 'gt' as const, value: 50, tone: 'green' as const }
  const card = (alerts: unknown[]) => ({ v: 1 as const, widgets: [{ id: 'w1', type: 'tile' as const, w: 1, h: 1, series: [{ measure: 'orders.placed' }], alerts }] }) as never

  it("is kept for the one who saved it, from the session, and never in the board", async () => {
    expect(await updateDashboard('d1', 'a2', { layout: card([{ ...LT, notify: true }, GT]) })).toBe('ok')
    const saved = JSON.parse(String(updates()[0].values[2]))
    expect(saved.widgets[0].alerts).toEqual([LT, GT])
    const [drop, add] = db.calls.filter((c) => c.text.includes('analytics_dashboard_watchers'))
    // Rules the board no longer has are nobody's; of the rest only this person's own is switched off.
    expect(drop.text).toMatch(/^DELETE[\s\S]*w\.admin_id = \$2 AND NOT/)
    expect(drop.values).toEqual(['d1', 'a2', ['w1', 'w1'], ['lt:10', 'gt:50'], ['w1'], ['lt:10']])
    expect(add.values).toEqual(['d1', 'a2', ['w1'], ['lt:10']])
  })

  it('shows each person their own', async () => {
    db.row!.layout = card([{ ...LT, notify: true }, GT])
    db.asked = [{ dashboard_id: 'd1', card_id: 'w1', rule: 'gt:50' }]
    expect((await getDashboard('d1', 'a2'))!.layout.widgets[0].alerts).toEqual([LT, { ...GT, notify: true }])
  })

  it("carries nobody's in a layout published for the team", async () => {
    await publishLayout('a1', 'orders.overview.kpis', card([{ ...LT, notify: true }]))
    expect(JSON.parse(String(db.calls[0].values[1])).widgets[0].alerts).toEqual([LT])
  })
})

describe('a card the viewer may not read', () => {
  const F = { dim: 'status', op: 'is' as const, values: ['paid'] }
  const LT = { op: 'lt' as const, value: 10, tone: 'red' as const }
  const secret = { v: 1, widgets: [{ id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.value', filters: [F] }], filters: [F], target: 100000, alerts: [LT] }] }
  const may = (m: string) => m !== 'orders.value'

  it('keeps its place but not its filters, goal or limits', async () => {
    db.row!.layout = secret
    const w = (await getDashboard('d1', 'a2', may))!.layout.widgets[0]
    expect([w.id, w.filters, w.target, w.alerts, w.series![0]]).toEqual(['w1', undefined, undefined, undefined, { measure: 'orders.value' }])
    expect((await getDashboard('d1', 'a1'))!.layout.widgets[0].target).toBe(100000)
  })

  it("nor on the store's layout of a page section, also when such a person publishes it", async () => {
    db.layouts = [{ area_key: 'orders.overview.kpis', admin_id: null, layout: secret }, { area_key: 'orders.overview.kpis', admin_id: 'a2', layout: secret }]
    const got = await getLayouts('a2', may)
    expect(got.store['orders.overview.kpis'].widgets[0].target).toBeUndefined()
    expect(got.mine['orders.overview.kpis'].widgets[0].target).toBe(100000)
    const seen = got.store['orders.overview.kpis']
    await publishLayout('a2', 'orders.overview.kpis', { ...seen, widgets: [{ ...seen.widgets[0], w: 2 }] }, may)
    const saved = JSON.parse(String(db.calls.find((c) => c.text.includes('INSERT INTO admin_widget_layouts'))!.values[1]))
    expect(saved.widgets[0]).toMatchObject({ w: 2, target: 100000, filters: [F], alerts: [LT] })
  })

  it('keeps them when such an editor saves the board', async () => {
    db.row!.layout = secret
    const seen = (await getDashboard('d1', 'a2', may))!.layout
    expect(await updateDashboard('d1', 'a2', { layout: { ...seen, widgets: [{ ...seen.widgets[0], w: 2 }] } }, may)).toBe('ok')
    const saved = JSON.parse(String(updates()[0].values[2]))
    expect(saved.widgets[0]).toMatchObject({ w: 2, target: 100000, filters: [F], alerts: [LT], series: [{ measure: 'orders.value', filters: [F] }] })
  })
})
