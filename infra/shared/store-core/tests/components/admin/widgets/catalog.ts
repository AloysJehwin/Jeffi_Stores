import type { CatalogMeta, WidgetQuery } from '@/lib/dashboards/types'

// A small catalog, and the analytics routes answering with it.

export const CATALOG: CatalogMeta = {
  groups: ['orders', 'revenue'],
  measures: [
    { id: 'orders.placed', cube: 'orders', group: 'orders', format: 'count', better: 'up', snapshot: false },
    { id: 'orders.value', cube: 'orders', group: 'revenue', format: 'money', better: 'up', snapshot: false },
    { id: 'traffic.sessions', cube: 'traffic', group: 'traffic', format: 'count', better: 'up', snapshot: false },
    // Kept by the day, as expenses are.
    { id: 'expenses.amount', cube: 'orders', group: 'expenses', format: 'money', better: 'down', snapshot: false, daily: true },
  ],
  cubes: [
    { id: 'orders', dims: [{ id: 'status', kind: 'enum', label: 'orderStatus', values: ['pending', 'shipped'] }, { id: 'city', kind: 'text', label: 'city' }] },
    { id: 'traffic', dims: [{ id: 'device', kind: 'enum', label: 'device', values: ['mobile', 'desktop'] }] },
  ],
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** `layouts`: what the layouts route has saved. */
export async function answer(url: string, init?: RequestInit, layouts: object = { mine: {}, store: {}, canPublish: false }): Promise<Response> {
  if (url.startsWith('/api/admin/analytics/layouts')) return json(init?.method ? { ok: true } : layouts)
  if (url === '/api/admin/analytics/catalog') return json({ catalog: CATALOG, canShare: true, canPublish: false })
  if (url === '/api/admin/analytics/query') {
    const q = JSON.parse(String(init?.body)) as WidgetQuery & { from: string; to: string }
    const series = q.series.map((s, i) => ({ key: `s${i}`, measure: s.measure, label: '', format: 'count', better: 'up', total: 42, compareTotal: 40, values: [] }))
    return json({ result: { labels: [], kind: 'total', series, from: q.from, to: q.to } })
  }
  return json({}, 404)
}
