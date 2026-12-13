import { query, withTransaction } from '@/lib/shared/db'
import { completeAutoTask } from '@/lib/shared/auto-tasks'
import { logMilestone } from './events'
import { expectedWeightGrams, sealProblems } from './logic'
import { getSession, isOpen, requireStatus } from './session-core'
import { loadBench, sessionPackages } from './sessions'
import { PackingError, type PackageRow, type SealProblem, type SessionRow } from './types'

export interface PackageInput {
  id?: string
  boxId?: string | null
  lengthCm?: number | null
  breadthCm?: number | null
  heightCm?: number | null
  weightGrams?: number | null
  awbNumber?: string | null
  items?: { orderItemId: string; qty: number }[]
}

const pos = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Replaces the session's packages with the posted list. Once sealed only the AWB of an existing package can change. */
export async function savePackages(sessionId: string, input: PackageInput[]): Promise<PackageRow[]> {
  const s = await getSession(sessionId)
  if (input.length > 20) throw new PackingError('Too many boxes', 400)
  if (!isOpen(s)) {
    requireStatus(s, 'packed', 'labelled', 'awaiting_pickup')
    for (const p of input) if (p.id) await query(`UPDATE order_packages SET awb_number = $3, updated_at = NOW() WHERE id = $1 AND pack_session_id = $2`, [p.id, sessionId, p.awbNumber?.trim() || null])
    return sessionPackages(sessionId)
  }
  await withTransaction(async c => {
    const keep: string[] = []
    let no = 0
    for (const p of input) {
      no += 1
      let dims = { l: pos(p.lengthCm), b: pos(p.breadthCm), h: pos(p.heightCm) }
      if (p.boxId && !dims.l && !dims.b && !dims.h) {
        const box = (await c.query(`SELECT length_cm, breadth_cm, height_cm FROM packaging_boxes WHERE id = $1`, [p.boxId])).rows[0]
        if (box) dims = { l: Number(box.length_cm), b: Number(box.breadth_cm), h: Number(box.height_cm) }
      }
      const items = JSON.stringify((p.items ?? []).filter(i => i.orderItemId && pos(i.qty)).map(i => ({ orderItemId: i.orderItemId, qty: Number(i.qty) })))
      const fields = [p.boxId ?? null, no, dims.l, dims.b, dims.h, pos(p.weightGrams) ? Math.round(Number(p.weightGrams)) : null, items, p.awbNumber?.trim() || null]
      // The update binds only what it uses: Postgres cannot type a parameter the statement never reads.
      const row = p.id
        ? (await c.query(`UPDATE order_packages SET box_id=$2, package_no=$3, length_cm=$4, breadth_cm=$5, height_cm=$6, weight_grams=$7, items=$8, awb_number=COALESCE($9, awb_number), updated_at=NOW() WHERE id=$10 AND pack_session_id=$1 RETURNING id`, [sessionId, ...fields, p.id])).rows[0]
        : (await c.query(`INSERT INTO order_packages (pack_session_id, order_id, warehouse_id, box_id, package_no, length_cm, breadth_cm, height_cm, weight_grams, items, awb_number) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [sessionId, s.orderId, s.warehouseId, ...fields])).rows[0]
      if (row) keep.push(row.id)
    }
    await c.query(`DELETE FROM order_packages WHERE pack_session_id = $1 AND NOT (id = ANY($2::uuid[])) AND awb_number IS NULL`, [sessionId, keep])
  })
  return sessionPackages(sessionId)
}

/** Closes the box: checks the station settings, stamps the packages and the session. Warnings do not stop it. */
export async function sealSession(sessionId: string, adminId: string): Promise<{ session: SessionRow; problems: SealProblem[] }> {
  const s = await getSession(sessionId)
  if (s.status === 'on_hold') throw new PackingError('Release the hold first', 409)
  requireStatus(s, 'packing')
  const b = await loadBench(sessionId)
  const box = b.boxes.find(x => x.id === b.packages[0]?.boxId) ?? null
  const problems = sealProblems(
    { tally: b.tally, packages: b.packages, photoCount: b.photos.length, expectedGrams: expectedWeightGrams(b.items, b.tally, box) },
    b.settings
  )
  const blocking = problems.filter(p => p.severity === 'block')
  if (blocking.length) throw new PackingError('The box is not ready to seal', 422, { problems: blocking.map(p => p.code) })
  await withTransaction(async c => {
    // One box with nothing assigned holds everything that was packed.
    if (b.packages.length === 1 && b.packages[0].items.length === 0) {
      const items = b.tally.lines.filter(l => l.packed > 0).map(l => ({ orderItemId: l.itemId, qty: l.packed }))
      await c.query(`UPDATE order_packages SET items = $2 WHERE id = $1`, [b.packages[0].id, JSON.stringify(items)])
    }
    await c.query(`UPDATE order_packages SET sealed_at = NOW(), updated_at = NOW() WHERE pack_session_id = $1`, [sessionId])
    await c.query(`UPDATE pack_sessions SET status = 'packed', packed_at = NOW(), updated_at = NOW() WHERE id = $1`, [sessionId])
    await c.query(`UPDATE orders SET packed_at = COALESCE(packed_at, NOW()) WHERE id = $1`, [s.orderId])
  })
  await logMilestone(sessionId, s.orderId, adminId, 'seal', { packages: b.packages.length, warnings: problems.filter(p => p.severity === 'warn').map(p => p.code) })
  await completeAutoTask('pack_exception', sessionId, { actorAdminId: adminId })
  return { session: await getSession(sessionId), problems }
}
