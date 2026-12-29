import { logActivity } from './activity'
import { deleteStoredObjects } from './attachments'
import { TaskError } from './errors'
import { notifyTask } from './notify'
import { PRIORITIES, type BulkAction, type Priority } from './types'
import { UUID_RE, one, rows, tx, type Db } from './sql'
import { addWatchers, watcherIds } from './watchers'

// One change to many issues from the list's selection. Issues the change can't apply to (another project's status
// or sprint, a transition the workflow forbids) are skipped, not failed. Returns how many changed.

const KEY = `(SELECT p.key FROM task_projects p WHERE p.id = t.project_id) || '-' || t.number`

type Changed = { id: string; key: string; title: string; old_value: string | null }

const asList = (value: unknown): string[] => (Array.isArray(value) ? value : typeof value === 'string' ? [value] : []).map(v => String(v).trim()).filter(Boolean)

export async function bulkUpdate(actorId: string, ids: string[], action: BulkAction, value: unknown): Promise<{ updated: number }> {
  const notices: (() => Promise<void>)[] = []
  const updated = await tx(async db => {
    const changed = await apply(db, actorId, ids, action, value, notices)
    if (action !== 'delete' && changed.length) {
      const field = action === 'assign' ? 'assignee' : action.startsWith('labels') ? 'labels' : action
      await logActivity(
        db,
        changed.map(c => ({ taskId: c.id, actorId, kind: 'field' as const, field, oldValue: c.old_value, newValue: Array.isArray(value) ? value.join(',') : ((value as string | null) ?? null), meta: { bulk: true } }))
      )
    }
    return changed.length
  })
  for (const send of notices) await send()
  return { updated }
}

async function apply(db: Db, actorId: string, ids: string[], action: BulkAction, value: unknown, notices: (() => Promise<void>)[]): Promise<Changed[]> {
  const id = typeof value === 'string' && value ? value : null
  if (action !== 'assign' && action !== 'sprint' && action !== 'delete' && action !== 'labels_add' && action !== 'labels_remove' && !id) throw new TaskError(400, 'bulkValue')
  if (id && (action === 'assign' || action === 'sprint' || action === 'status') && !UUID_RE.test(id)) throw new TaskError(400, 'bulkValue')
  const old = (col: string) => `old AS (SELECT t.id, ${col} AS old_value FROM tasks t WHERE t.id = ANY($1::uuid[]) FOR UPDATE)`

  switch (action) {
    case 'assign': {
      if (id && !(await one(db, `SELECT 1 FROM admins WHERE id = $1 AND is_active = true`, [id]))) throw new TaskError(400, 'assigneeInvalid')
      const changed = await rows<Changed>(
        db,
        `WITH ${old('t.assigned_to::text')}
         UPDATE tasks t SET assigned_to = $2 FROM old WHERE t.id = old.id AND t.assigned_to IS DISTINCT FROM $2::uuid
         RETURNING t.id, ${KEY} AS key, t.title, old.old_value`,
        [ids, id]
      )
      if (id) {
        for (const c of changed) await addWatchers(db, c.id, [id])
        notices.push(async () => {
          for (const c of changed) await notifyTask('assigned', c, [id], { actorId })
        })
      }
      return changed
    }
    case 'status': {
      const next = await one(db, `SELECT project_id, key, name, category FROM task_statuses WHERE id = $1`, [id])
      if (!next) throw new TaskError(400, 'statusInvalid')
      const changed = await rows<Changed>(
        db,
        `WITH ${old('t.status_id::text')}, cur AS (
           SELECT t.id, t.status_id, COALESCE(s.category, 'todo') AS category FROM tasks t JOIN old ON old.id = t.id LEFT JOIN task_statuses s ON s.id = t.status_id
            WHERE t.project_id = $3 AND t.status_id IS DISTINCT FROM $2::uuid
              AND (NOT EXISTS (SELECT 1 FROM task_transitions tr WHERE tr.from_status_id = t.status_id)
                   OR EXISTS (SELECT 1 FROM task_transitions tr WHERE tr.from_status_id = t.status_id AND tr.to_status_id = $2)))
         UPDATE tasks t SET status_id = $2,
                completed_by = CASE WHEN $4 = 'done' AND cur.category <> 'done' THEN $5::uuid ELSE t.completed_by END
           FROM cur JOIN old ON old.id = cur.id
          WHERE t.id = cur.id
         RETURNING t.id, ${KEY} AS key, t.title, old.old_value`,
        [ids, id, next.project_id, next.category, actorId]
      )
      notices.push(async () => {
        for (const c of changed) await notifyTask('status', c, await watcherIds(c.id), { actorId, status: { key: next.key, name: next.name } })
      })
      return changed
    }
    case 'priority': {
      if (!PRIORITIES.includes(id as Priority)) throw new TaskError(400, 'bulkValue')
      return rows<Changed>(
        db,
        `WITH ${old('t.priority')}
         UPDATE tasks t SET priority = $2 FROM old WHERE t.id = old.id AND t.priority <> $2
         RETURNING t.id, ${KEY} AS key, t.title, old.old_value`,
        [ids, id]
      )
    }
    case 'sprint': {
      let projectId: string | null = null
      if (id) {
        const sp = await one(db, `SELECT project_id FROM task_sprints WHERE id = $1 AND state <> 'closed'`, [id])
        if (!sp) throw new TaskError(400, 'sprintInvalid')
        projectId = sp.project_id
      }
      return rows<Changed>(
        db,
        `WITH ${old('t.sprint_id::text')}
         UPDATE tasks t SET sprint_id = $2 FROM old
          WHERE t.id = old.id AND t.sprint_id IS DISTINCT FROM $2::uuid AND ($3::uuid IS NULL OR t.project_id = $3)
         RETURNING t.id, ${KEY} AS key, t.title, old.old_value`,
        [ids, id, projectId]
      )
    }
    case 'labels_add':
    case 'labels_remove': {
      const labels = [...new Set(asList(value).map(l => l.replace(/\s+/g, '-')))].slice(0, 20)
      if (!labels.length) throw new TaskError(400, 'bulkValue')
      const expr =
        action === 'labels_add'
          ? `t.labels || ARRAY(SELECT x FROM unnest($2::text[]) AS x WHERE NOT x = ANY(t.labels))`
          : `ARRAY(SELECT x FROM unnest(t.labels) AS x WHERE NOT x = ANY($2::text[]))`
      const when = action === 'labels_add' ? `NOT (t.labels @> $2::text[])` : `t.labels && $2::text[]`
      return rows<Changed>(
        db,
        `WITH ${old(`array_to_string(t.labels, ',')`)}
         UPDATE tasks t SET labels = ${expr} FROM old WHERE t.id = old.id AND ${when}
         RETURNING t.id, ${KEY} AS key, t.title, old.old_value`,
        [ids, labels]
      )
    }
    case 'delete': {
      const keys = (await rows<{ storage_key: string }>(db, `SELECT storage_key FROM task_attachments WHERE task_id = ANY($1::uuid[])`, [ids])).map(r => r.storage_key)
      const changed = await rows<Changed>(db, `DELETE FROM tasks t WHERE t.id = ANY($1::uuid[]) RETURNING t.id, '' AS key, t.title, NULL AS old_value`, [ids])
      notices.push(() => deleteStoredObjects(keys))
      return changed
    }
  }
  throw new TaskError(400, 'bulkValue')
}
