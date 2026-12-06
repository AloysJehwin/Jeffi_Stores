import { NextRequest, NextResponse } from 'next/server'
import { queryOne, withTransaction } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp } from '@/lib/auth/account-security'
import { hasScope } from '@/lib/auth/scopes'
import { adminApi } from '@/lib/i18n/api-text'

// Columns captured in snapshot — product col name → variant col name
const COL_MAP: Record<string, string> = {
  mrp_ex_gst: 'mrp_ex_gst',
  mrp: 'mrp',
  price_ex_gst: 'price_ex_gst',
  base_price: 'price',
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'inflation:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const stepUp = await requireStepUp(request, admin, 'pricing')
  if (stepUp) return stepUp

  const { log_id } = await request.json()
  if (!log_id) return NextResponse.json({ error: await adminApi('logIdRequired') }, { status: 400 })

  const log = await queryOne(
    `SELECT id, category_id, category_name, percentage, applied_fields, snapshot, is_rollback, rolled_back_at
     FROM price_inflation_log WHERE id = $1`,
    [log_id]
  )

  if (!log) return NextResponse.json({ error: await adminApi('logEntryNotFound') }, { status: 404 })
  if (!log.snapshot || log.snapshot.length === 0)
    return NextResponse.json({ error: 'No snapshot available for this entry' }, { status: 400 })
  if (log.rolled_back_at)
    return NextResponse.json({ error: 'This inflation has already been rolled back' }, { status: 400 })
  if (log.is_rollback) return NextResponse.json({ error: await adminApi('cannotRollBackARollbackEntry') }, { status: 400 })

  const snapshot: any[] = log.snapshot
  const appliedCols = Object.keys(COL_MAP)

  try {
    await withTransaction(async client => {
      const rollbackId = crypto.randomUUID()
      await client.query(`SELECT set_config('audit.inflation_id', $1, true)`, [rollbackId])

      for (const p of snapshot) {
        const setClauses: string[] = []
        const values: any[] = []
        let i = 1

        for (const col of appliedCols) {
          const before = p.before[col]
          if (before != null) {
            setClauses.push(`${col} = $${i++}`)
            values.push(before)
          }
        }

        if (setClauses.length > 0) {
          values.push(p.id)
          await client.query(
            `UPDATE products SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${i}`,
            values
          )
        }

        for (const v of p.variants || []) {
          const vClauses: string[] = []
          const vValues: any[] = []
          let vi = 1

          for (const col of appliedCols) {
            const variantCol = COL_MAP[col]
            const before = v.before[col]
            if (before != null) {
              vClauses.push(`${variantCol} = $${vi++}`)
              vValues.push(before)
            }
          }

          if (vClauses.length > 0) {
            vValues.push(v.id)
            await client.query(
              `UPDATE product_variants SET ${vClauses.join(', ')}, updated_at = NOW() WHERE id = $${vi}`,
              vValues
            )
          }
        }
      }

      // Restore sub-variants — not in snapshot (added after original feature), but we can recompute
      // from the restored product mrp_ex_gst using each sv's own mrp_ex_gst ratio.
      // For simplicity: rollback only restores product + variant rows (same as before).

      await client.query(`UPDATE price_inflation_log SET rolled_back_at = NOW(), rolled_back_by = $1 WHERE id = $2`, [
        (admin.first_name && admin.last_name ? `${admin.first_name} ${admin.last_name}` : admin.email) || 'admin',
        log_id,
      ])

      await client.query(
        `INSERT INTO price_inflation_log (id, category_id, category_name, percentage, applied_fields, product_count, applied_by, is_rollback)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
        [
          rollbackId,
          log.category_id,
          log.category_name,
          log.percentage,
          log.applied_fields,
          snapshot.length,
          (admin.first_name && admin.last_name ? `${admin.first_name} ${admin.last_name}` : admin.email) || 'admin',
        ]
      )
    })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to rollback' }, { status: 500 })
  }

  return NextResponse.json({ success: true, product_count: snapshot.length })
}
