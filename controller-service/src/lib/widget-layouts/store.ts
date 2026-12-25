import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { checkLayout } from '@/lib/dashboards/layout'
import type { AreaLayout } from '@/lib/dashboards/types'

// Card layouts of the staff console and the owner portal (console_widget_layouts): each person's own, and the default
// for everyone of their kind (actor_id NULL). An owner keeps one set across all their stores.

export type ActorKind = 'staff' | 'owner'

export interface LayoutSet {
  mine: Record<string, AreaLayout>
  store: Record<string, AreaLayout>
}

export async function getLayouts(kind: ActorKind, actorId: string): Promise<LayoutSet> {
  const { rows } = await controlPlanePool().query<{ area_key: string; actor_id: string | null; layout: unknown }>(
    `SELECT area_key, actor_id, layout FROM console_widget_layouts WHERE actor_kind = $1 AND (actor_id = $2 OR actor_id IS NULL)`,
    [kind, actorId]
  )
  const out: LayoutSet = { mine: {}, store: {} }
  for (const r of rows) {
    const l = checkLayout(r.layout)
    if (l) (r.actor_id ? out.mine : out.store)[r.area_key] = l
  }
  return out
}

export async function saveLayout(kind: ActorKind, actorId: string, area: string, layout: AreaLayout) {
  await controlPlanePool().query(
    `INSERT INTO console_widget_layouts (area_key, actor_kind, actor_id, layout, updated_by)
     VALUES ($1, $2, $3, $4::jsonb, $3)
     ON CONFLICT (actor_kind, actor_id, area_key) WHERE actor_id IS NOT NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, kind, actorId, JSON.stringify(layout)]
  )
}

export async function deleteLayout(kind: ActorKind, actorId: string, area: string) {
  await controlPlanePool().query(`DELETE FROM console_widget_layouts WHERE actor_kind = $1 AND actor_id = $2 AND area_key = $3`, [kind, actorId, area])
}

/** The default of everyone of this kind for an area; null removes it, so the page's own shows again. */
export async function publishLayout(kind: ActorKind, actorId: string, area: string, layout: AreaLayout | null) {
  if (!layout) {
    await controlPlanePool().query(`DELETE FROM console_widget_layouts WHERE actor_kind = $1 AND actor_id IS NULL AND area_key = $2`, [kind, area])
    return
  }
  await controlPlanePool().query(
    `INSERT INTO console_widget_layouts (area_key, actor_kind, actor_id, layout, updated_by)
     VALUES ($1, $2, NULL, $3::jsonb, $4)
     ON CONFLICT (actor_kind, area_key) WHERE actor_id IS NULL
     DO UPDATE SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [area, kind, JSON.stringify(layout), actorId]
  )
}
