import 'server-only'
import { query, queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { checkLayout, checkSettings } from './layout'
import type { AreaLayout, DashboardAccess, DashboardDoc, DashboardSettings } from './types'

// Saved widget layouts (per admin and store defaults) and the Analytics page's dashboards.

export const MAX_DASHBOARDS = 50
export const MAX_SHARES = 100

const NAME_SQL = `COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email)`

// ── Area layouts ──

export interface LayoutSet {
  mine: Record<string, AreaLayout>
  store: Record<string, AreaLayout>
}

export async function getLayouts(adminId: string): Promise<LayoutSet> {
  const rows = await queryMany<{ area_key: string; admin_id: string | null; layout: unknown }>(
    `SELECT area_key, admin_id, layout FROM admin_widget_layouts WHERE admin_id = $1 OR admin_id IS NULL`,
    [adminId]
  )
  const out: LayoutSet = { mine: {}, store: {} }
  for (const r of rows) {
    const l = checkLayout(r.layout)
    if (l) (r.admin_id ? out.mine : out.store)[r.area_key] = l
  }
  return out
}

export async function saveLayout(adminId: string, area: string, layout: AreaLayout) {
  await query(
    `INSERT INTO admin_widget_layouts (area_key, admin_id, layout, updated_by)
     VALUES ($1, $2, $3::jsonb, $2)
     ON CONFLICT (admin_id, area_key) WHERE admin_id IS NOT NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, adminId, JSON.stringify(layout)]
  )
}

export async function deleteLayout(adminId: string, area: string) {
  await query(`DELETE FROM admin_widget_layouts WHERE admin_id = $1 AND area_key = $2`, [adminId, area])
}

/** The store-wide default for an area; null removes it so everyone sees the built-in one again. */
export async function publishLayout(adminId: string, area: string, layout: AreaLayout | null) {
  if (!layout) {
    await query(`DELETE FROM admin_widget_layouts WHERE admin_id IS NULL AND area_key = $1`, [area])
    return
  }
  await query(
    `INSERT INTO admin_widget_layouts (area_key, admin_id, layout, updated_by)
     VALUES ($1, NULL, $2::jsonb, $3)
     ON CONFLICT (area_key) WHERE admin_id IS NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, JSON.stringify(layout), adminId]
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

function toDoc(r: DashRow, adminId: string): DashboardDoc {
  const mine = r.owner_id === adminId
  const canEdit = mine || r.team_access === 'edit' || r.share_access === 'edit'
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    layout: checkLayout(r.layout) ?? { v: 1, widgets: [] },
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

/** The Analytics page's dashboards; with `pages`, the boards of page areas instead. */
export async function listDashboards(adminId: string, { pages = false } = {}): Promise<DashboardDoc[]> {
  const rows = await queryMany<DashRow>(
    `${SELECT_DASH} WHERE ${VISIBLE} AND d.area_key IS ${pages ? 'NOT ' : ''}NULL ORDER BY (d.owner_id = $1) DESC, d.updated_at DESC LIMIT 200`,
    [adminId]
  )
  return rows.map((r) => toDoc(r, adminId))
}

export async function getDashboard(id: string, adminId: string): Promise<DashboardDoc | null> {
  const r = await queryOne<DashRow>(`${SELECT_DASH} WHERE d.id = $2 AND ${VISIBLE}`, [adminId, id])
  return r ? toDoc(r, adminId) : null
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
  const r = await queryOne<{ id: string }>(
    `INSERT INTO analytics_dashboards (owner_id, name, description, layout, settings, template_key, area_key, updated_by)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $1) RETURNING id`,
    [adminId, input.name, input.description ?? '', JSON.stringify(input.layout), JSON.stringify(input.settings), input.templateKey ?? null, input.area ?? null]
  )
  return r!.id
}

export interface DashboardPatch {
  name?: string
  description?: string
  layout?: AreaLayout
  settings?: DashboardSettings
  teamAccess?: DashboardAccess
}

/** Applies a patch the caller may make: editors change content, only the owner changes team access. */
export async function updateDashboard(id: string, adminId: string, patch: DashboardPatch): Promise<'ok' | 'not_found' | 'forbidden'> {
  const doc = await getDashboard(id, adminId)
  if (!doc) return 'not_found'
  if (!doc.canEdit || (patch.teamAccess !== undefined && !doc.mine)) return 'forbidden'
  const sets: string[] = []
  const values: unknown[] = [id, adminId]
  const set = (col: string, v: unknown, cast = '') => {
    values.push(v)
    sets.push(`${col} = $${values.length}${cast}`)
  }
  if (patch.name !== undefined) set('name', patch.name)
  if (patch.description !== undefined) set('description', patch.description)
  if (patch.layout !== undefined) set('layout', JSON.stringify(patch.layout), '::jsonb')
  if (patch.settings !== undefined) set('settings', JSON.stringify(patch.settings), '::jsonb')
  if (patch.teamAccess !== undefined) set('team_access', patch.teamAccess)
  if (!sets.length) return 'ok'
  await query(`UPDATE analytics_dashboards SET ${sets.join(', ')}, updated_by = $2, updated_at = now() WHERE id = $1`, values)
  return 'ok'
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
