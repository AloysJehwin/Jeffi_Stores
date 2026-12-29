import type { ListColumn, ListColumnFormat } from './columns'

// Building blocks of the lists' extra columns (own columns). Keys double as the heading's word.

export const lc = (key: string, sql: string, format: ListColumnFormat = 'text', extra: Partial<ListColumn> = {}): ListColumn => ({ key, sql, format, ...extra })

/** Columns whose value a reader of the list does not see on the record: they take `scope` too (ListColumn.scope). */
export const needs = (scope: string, ...cols: ListColumn[]): ListColumn[] => cols.map(c => ({ ...c, scope }))

const NAME = `COALESCE(NULLIF(btrim(concat_ws(' ', lcu.first_name, lcu.last_name)), ''), lcu.email)`
const ADMIN = (adminId: string) => `(SELECT ${NAME} FROM admins lca JOIN users lcu ON lcu.id = lca.user_id WHERE lca.id = ${adminId})`

/** The admin a column of the row names. */
export const byAdmin = (key: string, adminId: string): ListColumn => lc(key, ADMIN(adminId), 'person', { sort: false })

// The activity log (admin_audit_log) holds every change: rows of the audit trigger (table names, the
// acting admin or none for a customer or a job) and rows routes write (singular names).
const CHANGES = "('create', 'update', 'delete', 'activate', 'deactivate', 'feature', 'unfeature', 'inventory_adjust', 'price_change', 'approve', 'reject')"
const logged = (types: string[], id: string, cond: string, order: 'ASC' | 'DESC') =>
  ADMIN(`(SELECT lcl.admin_id FROM admin_audit_log lcl WHERE lcl.entity_type IN (${types.map(t => `'${t}'`).join(', ')})
     AND lcl.entity_id = (${id})::text AND ${cond} ORDER BY lcl.created_at ${order} LIMIT 1)`)

/** Who made the row: the admin of its first create entry; nothing when a customer or a job made it. */
export const createdBy = (types: string[], id: string): ListColumn => lc('created_by', logged(types, id, "lcl.action = 'create'", 'ASC'), 'person', { sort: false })

/** Who changed it last: the admin of the latest change in the log; nothing when that change was a customer's or a job's. */
export const changedBy = (types: string[], id: string): ListColumn => lc('changed_by', logged(types, id, `lcl.action IN ${CHANGES}`, 'DESC'), 'person', { sort: false })

/** Option values worded as the list's filter shows them. */
export const wordsOf = (options: { value: string; label: string }[]) => Object.fromEntries(options.map(o => [o.value, o.label]))
