import { queryMany } from '@/lib/shared/db'
import { eventFromRow, packageFromRow, sessionPhotos } from './sessions'
import { sessionFromRow, SESSION_COLS } from './session-core'
import type { PackEventRow, PackPhoto, PackageRow, SessionRow } from './types'

export interface OrderPackingSummary {
  sessions: (SessionRow & { warehouseName: string | null; packerName: string | null; packages: PackageRow[]; photos: PackPhoto[]; events: PackEventRow[] })[]
}

/** Everything the order view's packing card shows: each session with its boxes, photos and recent events. */
export async function orderPackingSummary(orderId: string): Promise<OrderPackingSummary> {
  const rows = await queryMany(
    `SELECT ${SESSION_COLS.split(',').map(c => `ps.${c.trim()}`).join(', ')}, w.name AS warehouse_name,
            (SELECT TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = ps.packer_id) AS packer_name
       FROM pack_sessions ps LEFT JOIN warehouses w ON w.id = ps.warehouse_id
      WHERE ps.order_id = $1 AND ps.status <> 'cancelled' ORDER BY ps.started_at`,
    [orderId]
  )
  const sessions = await Promise.all(
    rows.map(async r => {
      const [pk, ev, photos] = await Promise.all([
        queryMany(`SELECT * FROM order_packages WHERE pack_session_id = $1 ORDER BY package_no`, [r.id]),
        queryMany(`SELECT * FROM pack_events WHERE session_id = $1 AND undone_at IS NULL AND kind <> 'scan' ORDER BY created_at DESC LIMIT 30`, [r.id]),
        sessionPhotos(r.id),
      ])
      return { ...sessionFromRow(r), warehouseName: r.warehouse_name ?? null, packerName: r.packer_name || null, packages: pk.map(packageFromRow), photos, events: ev.map(eventFromRow) }
    })
  )
  return { sessions }
}
