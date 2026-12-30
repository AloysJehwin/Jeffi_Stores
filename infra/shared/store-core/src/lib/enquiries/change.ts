import { hasScope } from '@/lib/auth/scopes'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { NAME } from '@/lib/tasks/sql'
import type { Person } from '@/lib/tasks/types'
import { ENQUIRIES_PATH, sourceName, type EnquiryStatus } from './sources'

// What the staff do with an enquiry. A new one is in work as soon as somebody does anything with it.

/** Part of an UPDATE's SET list. */
export const TOUCHED = `status = CASE WHEN status = 'new' THEN 'in_work' ELSE status END, status_at = CASE WHEN status = 'new' THEN now() ELSE status_at END, updated_at = now()`

export interface EnquiryChange {
  status?: EnquiryStatus
  assignedTo?: string | null
  note?: string | null
  product?: { productId: string; variantId: string | null } | null
  customerId?: string | null
}

export type ChangeOutcome = 'done' | 'missing' | 'person' | 'product' | 'customer'

/** Staff an enquiry can be given to: active, and able to read enquiries. By name. */
export async function enquiryPeople(): Promise<Person[]> {
  const list = await queryMany<{ id: string; name: string | null; role: string; scopes: unknown }>(
    `SELECT a.id::text AS id, ${NAME('u')} AS name, a.role, a.scopes FROM admins a JOIN users u ON u.id = a.user_id WHERE a.is_active IS TRUE ORDER BY 2`
  )
  const may = await Promise.all(list.map(async a => hasScope(a.role, await storedAdminScopes(a.role, a.scopes), 'enquiries:read')))
  return list.filter((_, i) => may[i]).map(a => ({ id: a.id, name: a.name ?? '' }))
}

async function refused(c: EnquiryChange): Promise<ChangeOutcome | null> {
  if (c.assignedTo && !(await enquiryPeople()).some(p => p.id === c.assignedTo)) return 'person'
  if (c.product) {
    const p = await queryOne(
      `SELECT 1 FROM products p WHERE p.id = $1::uuid AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM product_variants v WHERE v.id = $2::uuid AND v.product_id = p.id))`,
      [c.product.productId, c.product.variantId]
    )
    if (!p) return 'product'
  }
  if (c.customerId && !(await queryOne(`SELECT 1 FROM users WHERE id = $1::uuid AND user_type IN ('customer', 'business') AND deleted_at IS NULL`, [c.customerId]))) return 'customer'
  return null
}

/** Changes an enquiry. Somebody it is given to by a colleague hears of it. */
export async function changeEnquiry(id: string, c: EnquiryChange, by: string): Promise<ChangeOutcome> {
  const no = await refused(c)
  if (no) return no
  const params: unknown[] = [id]
  const bind = (v: unknown) => `$${params.push(v)}`
  const sets: string[] = []
  if (c.assignedTo !== undefined) sets.push(`assigned_to = ${bind(c.assignedTo)}::uuid`)
  if (c.note !== undefined) sets.push(`note = ${bind(c.note?.trim() || null)}::text`)
  if (c.product !== undefined) sets.push(`product_id = ${bind(c.product?.productId ?? null)}::uuid`, `variant_id = ${bind(c.product?.variantId ?? null)}::uuid`)
  if (c.customerId !== undefined) sets.push(`user_id = ${bind(c.customerId)}::uuid`)
  if (c.status) {
    const s = bind(c.status)
    sets.push(`status = ${s}::text`, `status_at = CASE WHEN status = ${s}::text THEN status_at ELSE now() END`, `updated_at = now()`)
  } else sets.push(TOUCHED)
  const row = await queryOne<{ source: string; what: string | null; before: string | null }>(
    `WITH old AS (SELECT assigned_to FROM channel_enquiries WHERE id = $1::uuid)
     UPDATE channel_enquiries SET ${sets.join(', ')} WHERE id = $1::uuid
     RETURNING source, COALESCE(product_name, category_name) AS what, (SELECT assigned_to::text FROM old) AS before`,
    params
  )
  if (!row) return 'missing'
  if (c.assignedTo && c.assignedTo !== by && c.assignedTo !== row.before) {
    await createAdminNotification({
      type: 'enquiry_assigned',
      category: 'b2b',
      title: `${sourceName(row.source)} enquiry assigned to you${row.what ? `: ${row.what}` : ''}`.slice(0, 200),
      link: `${ENQUIRIES_PATH}/${id}/view`,
      entityType: 'enquiry',
      entityId: id,
      scope: 'enquiries:read',
      recipientAdminId: c.assignedTo,
    })
  }
  return 'done'
}

/** Deletes an enquiry for good. The source brings it again with the next reading, so its number is remembered. */
export async function deleteEnquiry(id: string): Promise<string | null> {
  const r = await queryOne<{ source: string }>(
    `WITH gone AS (DELETE FROM channel_enquiries WHERE id = $1::uuid RETURNING source, external_id),
          kept AS (INSERT INTO channel_enquiries_deleted (source, external_id) SELECT source, external_id FROM gone ON CONFLICT DO NOTHING)
     SELECT source FROM gone`,
    [id]
  )
  return r?.source ?? null
}

/** The buyer got an answer. */
export const replied = (id: string) => query(`UPDATE channel_enquiries SET replied_at = now(), ${TOUCHED} WHERE id = $1::uuid`, [id])
