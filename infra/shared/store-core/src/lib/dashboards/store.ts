import 'server-only'
import type { PoolClient } from 'pg'
import { query, queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { CATALOG, adds } from './catalog'
import { checkLayout, checkSettings, ruleKey } from './layout'
import { fitShows } from './shape'
import type { AreaLayout, DashboardAccess, DashboardDoc, DashboardSettings, WidgetConfig } from './types'

// Saved widget layouts (per admin and store defaults) and the Analytics page's dashboards.

export const MAX_DASHBOARDS = 50
export const MAX_SHARES = 100

const NAME_SQL = `COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email)`

/** What a card can't show is not kept: the settings offer none of it, a save that has it loses it here. */
const fit = (l: AreaLayout): AreaLayout => ({ ...l, widgets: l.widgets.map((w) => fitShows(w, (m) => adds(CATALOG.measures[m]?.expr ?? ''))) })

/** The layout with "Tell me" set by `asked` for every rule, and the rules that had it (card id, ruleKey). */
function notifyBy(l: AreaLayout, asked: (card: string, rule: string) => boolean): { layout: AreaLayout; on: [string, string][] } {
  const on: [string, string][] = []
  const widgets = l.widgets.map((w) => {
    if (!w.alerts?.length) return w
    const alerts = w.alerts.map(({ notify, ...a }) => {
      if (notify) on.push([w.id, ruleKey(a)])
      return asked(w.id, ruleKey(a)) ? { ...a, notify: true as const } : a
    })
    return { ...w, alerts }
  })
  return { layout: { ...l, widgets }, on }
}
const noNotify = (l: AreaLayout) => notifyBy(l, () => false)


// ── Area layouts ──

export interface LayoutSet {
  mine: Record<string, AreaLayout>
  store: Record<string, AreaLayout>
}

/** Whether the viewer may read a measure (catalog canUseMeasure with their scopes). */
export type MayRead = (measure: string) => boolean

const unreadable = (w: WidgetConfig, may: MayRead) => (w.series ?? []).some((s) => !may(s.measure))

/** A card the viewer may not read keeps its place, but not the values set on it: filters, goal and limits. */
function hideFrom(l: AreaLayout, may?: MayRead): AreaLayout {
  if (!may) return l
  const widgets = l.widgets.map((w) => {
    if (!unreadable(w, may)) return w
    const { filters: _f, target: _t, alerts: _a, ...rest } = w
    return { ...rest, ...(w.series && { series: w.series.map(({ filters: _s, ...s }) => s) }) }
  })
  return { ...l, widgets }
}

/** Saved by one who may not read a card: what they could not see of it stays as it was. */
function keepHidden(l: AreaLayout, stored: AreaLayout, may?: MayRead): AreaLayout {
  if (!may) return l
  const before = new Map(stored.widgets.map((w) => [w.id, w]))
  const widgets = l.widgets.map((w) => {
    const old = before.get(w.id)
    if (!old || !unreadable(w, may)) return w
    const series = w.series?.map((s, i) => (old.series?.[i]?.measure === s.measure && old.series[i].filters ? { ...s, filters: old.series[i].filters } : s))
    return { ...w, ...(series && { series }), ...(old.filters && { filters: old.filters }), ...(old.target !== undefined && { target: old.target }), ...(old.alerts && { alerts: old.alerts }) }
  })
  return { ...l, widgets }
}

/** The caller's own layouts and the store's; a store layout's cards the caller may not read come without their values. */
export async function getLayouts(adminId: string, may?: MayRead): Promise<LayoutSet> {
  const rows = await queryMany<{ area_key: string; admin_id: string | null; layout: unknown }>(
    `SELECT area_key, admin_id, layout FROM admin_widget_layouts WHERE admin_id = $1 OR admin_id IS NULL`,
    [adminId]
  )
  const out: LayoutSet = { mine: {}, store: {} }
  for (const r of rows) {
    const l = checkLayout(r.layout)
    if (l && r.admin_id) out.mine[r.area_key] = l
    else if (l) out.store[r.area_key] = hideFrom(l, may)
  }
  return out
}

export async function saveLayout(adminId: string, area: string, layout: AreaLayout) {
  await query(
    `INSERT INTO admin_widget_layouts (area_key, admin_id, layout, updated_by)
     VALUES ($1, $2, $3::jsonb, $2)
     ON CONFLICT (admin_id, area_key) WHERE admin_id IS NOT NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, adminId, JSON.stringify(fit(layout))]
  )
}

export async function deleteLayout(adminId: string, area: string) {
  await query(`DELETE FROM admin_widget_layouts WHERE admin_id = $1 AND area_key = $2`, [adminId, area])
}

/** The store-wide default for an area; null removes it so everyone sees the built-in one again. `may`: what the
 * publisher may read, so what they could not see of the published cards stays. */
export async function publishLayout(adminId: string, area: string, layout: AreaLayout | null, may?: MayRead) {
  if (!layout) {
    await query(`DELETE FROM admin_widget_layouts WHERE admin_id IS NULL AND area_key = $1`, [area])
    return
  }
  if (may) {
    const stored = await queryOne<{ layout: unknown }>(`SELECT layout FROM admin_widget_layouts WHERE admin_id IS NULL AND area_key = $1`, [area])
    const old = stored && checkLayout(stored.layout)
    if (old) layout = keepHidden(layout, old, may)
  }
  await query(
    `INSERT INTO admin_widget_layouts (area_key, admin_id, layout, updated_by)
     VALUES ($1, NULL, $2::jsonb, $3)
     ON CONFLICT (area_key) WHERE admin_id IS NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, JSON.stringify(noNotify(fit(layout)).layout), adminId]
  )
}

// ── Dashboards ──

interface DashRow {
  id: string
  owner_id: string
  owner_name: string | null
  name: string
  description: string
  layout: unknown
  settings: unknown
  template_key: string | null
  team_access: DashboardAccess
  share_access: 'view' | 'edit' | null
  area_key: string | null
  updated_at: Date | string
}

const SELECT_DASH = `
  SELECT d.id, d.owner_id, ${NAME_SQL} AS owner_name, d.name, d.description, d.layout, d.settings, d.template_key,
         d.team_access, s.access AS share_access, d.area_key, d.updated_at
  FROM analytics_dashboards d
  LEFT JOIN admins a ON a.id = d.owner_id
  LEFT JOIN users u ON u.id = a.user_id
  LEFT JOIN analytics_dashboard_shares s ON s.dashboard_id = d.id AND s.admin_id = $1`

const VISIBLE = `(d.owner_id = $1 OR d.team_access <> 'none' OR s.admin_id IS NOT NULL)`

// "Tell me" on a board is each person's own: kept per person from the session that switched it on, never in the
// board itself, so each sees and changes only their own (alerts.ts tells each as they would see the card).
async function askedBy(adminId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const rows = await queryMany<{ dashboard_id: string; card_id: string; rule: string }>(
    `SELECT dashboard_id, card_id, rule FROM analytics_dashboard_watchers WHERE admin_id = $1 AND dashboard_id = ANY($2::uuid[])`,
    [adminId, ids]
  )
  return new Set(rows.map((r) => `${r.dashboard_id}|${r.card_id}|${r.rule}`))
}

/** This person's "Tell me" as saved; the others' stay, but not for rules the board no longer has. */
async function keepAsked(client: PoolClient, id: string, adminId: string, layout: AreaLayout, on: [string, string][]) {
  const rules = layout.widgets.flatMap((w) => (w.alerts ?? []).map((a) => [w.id, ruleKey(a)] as const))
  await client.query(
    `DELETE FROM analytics_dashboard_watchers w WHERE w.dashboard_id = $1 AND (
       NOT EXISTS (SELECT 1 FROM unnest($3::text[], $4::text[]) AS r(card_id, rule) WHERE r.card_id = w.card_id AND r.rule = w.rule)
       OR (w.admin_id = $2 AND NOT EXISTS (SELECT 1 FROM unnest($5::text[], $6::text[]) AS o(card_id, rule) WHERE o.card_id = w.card_id AND o.rule = w.rule)))`,
    [id, adminId, rules.map((r) => r[0]), rules.map((r) => r[1]), on.map((r) => r[0]), on.map((r) => r[1])]
  )
  if (!on.length) return
  await client.query(
    `INSERT INTO analytics_dashboard_watchers (dashboard_id, card_id, rule, admin_id)
     SELECT $1, r.card_id, r.rule, $2 FROM unnest($3::text[], $4::text[]) AS r(card_id, rule)
     ON CONFLICT DO NOTHING`,
    [id, adminId, on.map((r) => r[0]), on.map((r) => r[1])]
  )
}

function toDoc(r: DashRow, adminId: string, asked: Set<string>, may?: MayRead): DashboardDoc {
  const mine = r.owner_id === adminId
  const canEdit = mine || r.team_access === 'edit' || r.share_access === 'edit'
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    layout: hideFrom(notifyBy(checkLayout(r.layout) ?? { v: 1, widgets: [] }, (card, rule) => asked.has(`${r.id}|${card}|${rule}`)).layout, may),
    settings: checkSettings(r.settings),
    templateKey: r.template_key,
    teamAccess: r.team_access,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    mine,
    canEdit,
    updatedAt: new Date(r.updated_at).toISOString(),
    ...(r.area_key && { area: r.area_key }),
  }
}

/** The Analytics page's dashboards; with `pages`, the boards of page areas instead. `may`: as the viewer may read them. */
export async function listDashboards(adminId: string, { pages = false, may }: { pages?: boolean; may?: MayRead } = {}): Promise<DashboardDoc[]> {
  const rows = await queryMany<DashRow>(
    `${SELECT_DASH} WHERE ${VISIBLE} AND d.area_key IS ${pages ? 'NOT ' : ''}NULL ORDER BY (d.owner_id = $1) DESC, d.updated_at DESC LIMIT 200`,
    [adminId]
  )
  const asked = await askedBy(adminId, rows.map((r) => r.id))
  return rows.map((r) => toDoc(r, adminId, asked, may))
}

export async function getDashboard(id: string, adminId: string, may?: MayRead): Promise<DashboardDoc | null> {
  const r = await queryOne<DashRow>(`${SELECT_DASH} WHERE d.id = $2 AND ${VISIBLE}`, [adminId, id])
  return r ? toDoc(r, adminId, await askedBy(adminId, [r.id]), may) : null
}

export interface DashboardInput {
  name: string
  description?: string
  layout: AreaLayout
  settings: DashboardSettings
  templateKey?: string | null
  /** A board of this page area. */
  area?: string
}

export async function countDashboards(adminId: string): Promise<number> {
  const r = await queryOne<{ n: string }>(`SELECT COUNT(*)::text AS n FROM analytics_dashboards WHERE owner_id = $1`, [adminId])
  return Number(r?.n ?? 0)
}

export async function createDashboard(adminId: string, input: DashboardInput): Promise<string> {
  const { layout, on } = noNotify(fit(input.layout))
  return withTransaction(async (client) => {
    const r = await client.query<{ id: string }>(
      `INSERT INTO analytics_dashboards (owner_id, name, description, layout, settings, template_key, area_key, updated_by)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $1) RETURNING id`,
      [adminId, input.name, input.description ?? '', JSON.stringify(layout), JSON.stringify(input.settings), input.templateKey ?? null, input.area ?? null]
    )
    const id = r.rows[0].id
    await keepAsked(client, id, adminId, layout, on)
    return id
  })
}

export interface DashboardPatch {
  name?: string
  description?: string
  layout?: AreaLayout
  settings?: DashboardSettings
  teamAccess?: DashboardAccess
  /** The board as the editor read it (DashboardDoc.updatedAt): a save by anyone since then refuses this one. */
  updatedAt?: string
}

/** Applies a patch the caller may make: editors change content, only the owner changes team access. `may`: what the
 * caller may read, so what they could not see of a card stays. */
export async function updateDashboard(id: string, adminId: string, patch: DashboardPatch, may?: MayRead): Promise<'ok' | 'not_found' | 'forbidden' | 'conflict'> {
  const doc = await getDashboard(id, adminId)
  if (!doc) return 'not_found'
  if (!doc.canEdit || (patch.teamAccess !== undefined && !doc.mine)) return 'forbidden'
  if (patch.updatedAt !== undefined && patch.updatedAt !== doc.updatedAt) return 'conflict'
  const sets: string[] = []
  const values: unknown[] = [id, adminId]
  const set = (col: string, v: unknown, cast = '') => {
    values.push(v)
    sets.push(`${col} = $${values.length}${cast}`)
  }
  if (patch.name !== undefined) set('name', patch.name)
  if (patch.description !== undefined) set('description', patch.description)
  const cards = patch.layout && noNotify(fit(keepHidden(patch.layout, doc.layout, may)))
  if (cards) set('layout', JSON.stringify(cards.layout), '::jsonb')
  if (patch.settings !== undefined) set('settings', JSON.stringify(patch.settings), '::jsonb')
  if (patch.teamAccess !== undefined) set('team_access', patch.teamAccess)
  if (!sets.length) return 'ok'
  // Asked again in the statement, so of two saves at once only one passes. updatedAt has the driver's milliseconds.
  let since = ''
  if (patch.updatedAt !== undefined) {
    values.push(patch.updatedAt)
    since = ` AND date_trunc('milliseconds', updated_at) = $${values.length}::timestamptz`
  }
  return withTransaction(async (client) => {
    const r = await client.query<{ id: string }>(`UPDATE analytics_dashboards SET ${sets.join(', ')}, updated_by = $2, updated_at = now() WHERE id = $1${since} RETURNING id`, values)
    // Nothing matched: saved by someone else since the editor read it, or (without a version) deleted meanwhile.
    if (!r.rows.length) return since ? 'conflict' : 'not_found'
    if (cards) await keepAsked(client, id, adminId, cards.layout, cards.on)
    return 'ok'
  })
}

export async function deleteDashboard(id: string, adminId: string): Promise<'ok' | 'not_found' | 'forbidden'> {
  const doc = await getDashboard(id, adminId)
  if (!doc) return 'not_found'
  if (!doc.mine) return 'forbidden'
  await query(`DELETE FROM analytics_dashboards WHERE id = $1 AND owner_id = $2`, [id, adminId])
  return 'ok'
}

// ── Shares ──

export interface ShareEntry {
  adminId: string
  name: string
  access: 'view' | 'edit'
}

export interface TeamMember {
  id: string
  name: string
}

export async function getShares(id: string): Promise<ShareEntry[]> {
  const rows = await queryMany<{ admin_id: string; name: string | null; access: 'view' | 'edit' }>(
    `SELECT s.admin_id, ${NAME_SQL} AS name, s.access
     FROM analytics_dashboard_shares s
     JOIN admins a ON a.id = s.admin_id
     LEFT JOIN users u ON u.id = a.user_id
     WHERE s.dashboard_id = $1
     ORDER BY 2`,
    [id]
  )
  return rows.map((r) => ({ adminId: r.admin_id, name: r.name ?? '', access: r.access }))
}

/** Active team members the owner can share with (not the owner). */
export async function teamMembers(exceptId: string): Promise<TeamMember[]> {
  const rows = await queryMany<{ id: string; name: string | null }>(
    `SELECT a.id, ${NAME_SQL} AS name
     FROM admins a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.is_active IS NOT FALSE AND a.id <> $1
     ORDER BY 2 NULLS LAST
     LIMIT 500`,
    [exceptId]
  )
  return rows.map((r) => ({ id: r.id, name: r.name ?? '' }))
}

/** Replaces the named shares; ids that are not active admins are skipped. */
export async function setShares(id: string, shares: { adminId: string; access: 'view' | 'edit' }[]) {
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM analytics_dashboard_shares WHERE dashboard_id = $1`, [id])
    if (!shares.length) return
    await client.query(
      `INSERT INTO analytics_dashboard_shares (dashboard_id, admin_id, access)
       SELECT $1, x.admin_id, x.access
       FROM unnest($2::uuid[], $3::text[]) AS x(admin_id, access)
       JOIN admins a ON a.id = x.admin_id AND a.is_active IS NOT FALSE
       ON CONFLICT (dashboard_id, admin_id) DO UPDATE SET access = EXCLUDED.access`,
      [id, shares.map((s) => s.adminId), shares.map((s) => s.access)]
    )
  })
}
