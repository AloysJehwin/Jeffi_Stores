import { branchesOf, buildWhere, normalizeQuery } from '@jeffi/list-filters'
import { getEntity } from '@/lib/filters/registry'
import { filterContext } from '@/lib/filters/run'
import { isBrowseKind, KIND_FILTERS } from './kinds'
import { canRead, sourceOf } from './records'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type RecordBrowsePage, type RecordCard, type RecordKind, type TeamViewer } from './types'

export const BROWSE_PAGE = 25
const COUNT_CAP = 500

/** One page of a kind's records under that admin list's own filters (its base rules apply, its default date window does not). */
export async function browseRecords(viewer: TeamViewer, kind: RecordKind, filters: URLSearchParams, page: number, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<RecordBrowsePage> {
  if (!s.records) throw new TeamHubError(400, 'Records can not be shared here')
  if (!isBrowseKind(kind)) throw new TeamHubError(400, 'That kind can not be listed')
  if (!canRead(viewer, kind)) throw new TeamHubError(403, "You can't see those records")
  const entity = getEntity(KIND_FILTERS[kind].entity)
  if (!entity) throw new TeamHubError(400, 'That kind can not be listed')

  const q = normalizeQuery(entity, filters)
  const ctx = await filterContext(entity, q)
  const params: unknown[] = []
  const subs = branchesOf(entity).map(b => {
    const w = buildWhere(b, q, params.length + 1, { ctx })
    params.push(...w.params)
    return `SELECT ${b.alias}.${b.pk ?? 'id'} FROM ${b.root} ${b.alias} ${w.where}`
  })

  const src = sourceOf(kind)
  const where = `WHERE ${src.browseCol ?? src.idCol} IN (${subs.join(' UNION ALL ')})${src.extra ? ` AND ${src.extra}` : ''}`
  const p = Math.max(1, Math.floor(page) || 1)
  const rows = await s.db.queryMany<any>(`${src.select} ${where} ORDER BY ${src.order}, ${src.idCol} LIMIT ${BROWSE_PAGE + 1} OFFSET ${(p - 1) * BROWSE_PAGE}`, params)

  let count = 0
  let capped = false
  if (p === 1) {
    const r = await s.db.queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM (${src.select} ${where} LIMIT ${COUNT_CAP + 1}) t`, params)
    const n = r?.n ?? 0
    count = Math.min(n, COUNT_CAP)
    capped = n > COUNT_CAP
  }

  const cards: RecordCard[] = rows.slice(0, BROWSE_PAGE).map(row => ({ kind, id: row.id, access: 'ok' as const, ...src.map(row) }))
  return { rows: cards, hasMore: rows.length > BROWSE_PAGE, count, capped }
}
