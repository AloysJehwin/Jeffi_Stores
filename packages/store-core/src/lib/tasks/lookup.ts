import { hasScope } from '@/lib/auth/scopes'
import { NAME, OPEN, binder, cardsSql, pool, rows, textMatch, toCard } from './sql'
import type { IssueCard, Person } from './types'

// Pickers: people who can work on tasks, labels in use, issues by key or title.

/** Active admins who can read tasks, by name. */
export async function listPeople(): Promise<Person[]> {
  const list = await rows<{ id: string; name: string | null; role: string; scopes: unknown }>(
    pool,
    `SELECT a.id, ${NAME('u')} AS name, a.role, a.scopes FROM admins a JOIN users u ON u.id = a.user_id WHERE a.is_active = true ORDER BY 2`
  )
  return list
    .filter(a => hasScope(a.role, Array.isArray(a.scopes) ? (a.scopes as string[]) : [], 'tasks:read'))
    .map(a => ({ id: a.id, name: a.name ?? '' }))
}

/** Distinct labels, most used first. */
export async function listLabels(q = ''): Promise<string[]> {
  const term = q.trim()
  const list = await rows<{ l: string }>(
    pool,
    `SELECT l FROM tasks, unnest(labels) AS l WHERE $1 = '' OR l ILIKE $2 GROUP BY l ORDER BY count(*) DESC, l LIMIT 50`,
    [term, `%${term.replace(/[\\%_]/g, c => `\\${c}`)}%`]
  )
  return list.map(r => r.l)
}

/** Issues by key or title for parent and link pickers: an exact key first, then open ones, then the latest. */
export async function searchIssues(q: string, opts: { projectId?: string | null; limit?: number } = {}): Promise<IssueCard[]> {
  if (!q.trim()) return []
  const params: unknown[] = []
  const bind = binder(params)
  const where = [textMatch(q, bind)]
  if (opts.projectId) where.push(`t.project_id = ${bind(opts.projectId)}`)
  const exact = bind(q.trim().toUpperCase())
  const order = `(p.key || '-' || t.number) = ${exact} DESC, ${OPEN} DESC, t.updated_at DESC`
  return (await rows(pool, cardsSql(where.join(' AND '), order, Math.min(opts.limit ?? 20, 50)), params)).map(toCard)
}
