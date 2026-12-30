import 'server-only'
import { queryMany, query } from '@/lib/shared/db'
import { ALL_TOURS, type TourProgress, type TourStatus } from './types'

/** This admin's finished and dismissed tours (includes the '*' row). */
export async function getProgress(adminId: string): Promise<TourProgress> {
  const rows = await queryMany<{ tour_id: string; version: number; status: TourStatus }>(
    `SELECT tour_id, version, status FROM admin_tour_progress WHERE admin_id = $1::uuid`,
    [adminId]
  )
  const out: TourProgress = {}
  for (const r of rows) out[r.tour_id] = { version: r.version, status: r.status }
  return out
}

export async function setProgress(adminId: string, tourId: string, version: number, status: TourStatus): Promise<void> {
  await query(
    `INSERT INTO admin_tour_progress (admin_id, tour_id, version, status) VALUES ($1::uuid, $2, $3, $4)
     ON CONFLICT (admin_id, tour_id) DO UPDATE SET version = EXCLUDED.version, status = EXCLUDED.status, updated_at = now()`,
    [adminId, tourId, version, status]
  )
}

/** Forgets everything, including the '*' opt-out: every tour can start again. */
export async function resetProgress(adminId: string): Promise<void> {
  await query(`DELETE FROM admin_tour_progress WHERE admin_id = $1::uuid`, [adminId])
}

/** Inputs for autoStartApplies: the store's earliest admin and this admin's own start date. */
export async function adminDates(adminId: string): Promise<{ storeFirstAdminAt: Date | null; adminCreatedAt: Date | null }> {
  const rows = await queryMany<{ first: Date | null; own: Date | null }>(
    `SELECT (SELECT min(created_at) FROM admins) AS first, (SELECT created_at FROM admins WHERE id = $1::uuid) AS own`,
    [adminId]
  )
  return { storeFirstAdminAt: rows[0]?.first ?? null, adminCreatedAt: rows[0]?.own ?? null }
}

export { ALL_TOURS }
