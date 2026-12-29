import { logActivity } from './activity'
import { toAttachment } from './attachments'
import { TaskError } from './errors'
import { notifyTask } from './notify'
import { ADMIN_NAME, findIssue, iso, one, person, pool, rows, tx } from './sql'
import type { Comment } from './types'
import { addWatchers, watcherIds } from './watchers'

// Comments. @mentions come from the client's list and from `@[Name](adminId)` tokens in the body; the mentioned
// hear about it as a mention, the other watchers as a comment, the author not at all.

const MENTION_RE = /@\[([^\]]{1,120})\]\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi

/** Admin ids named by `@[Name](id)` tokens, in order, once each. */
export function parseMentions(body: string): string[] {
  return [...new Set([...body.matchAll(MENTION_RE)].map(m => m[2].toLowerCase()))]
}

/** The client's mentions plus the body's tokens, kept to active admins. */
async function mentionIds(body: string, extra: string[] = []): Promise<string[]> {
  const wanted = [...new Set([...extra.map(v => v.toLowerCase()), ...parseMentions(body)])]
  if (!wanted.length) return []
  return (await rows<{ id: string }>(pool, `SELECT id FROM admins WHERE id = ANY($1::uuid[]) AND is_active = true`, [wanted])).map(r => r.id)
}

const SELECT = `SELECT c.id, c.task_id, c.author_id, ${ADMIN_NAME('c.author_id')} AS author_name, c.body, c.mentions, c.edited_at, c.created_at FROM task_comments c`

const toComment = (r: any, files: any[] = []): Comment => ({
  id: r.id,
  author: person(r.author_id, r.author_name),
  body: r.body,
  mentions: r.mentions ?? [],
  editedAt: iso(r.edited_at),
  createdAt: iso(r.created_at) ?? '',
  attachments: files.filter(f => f.comment_id === r.id).map(toAttachment),
})

export async function listComments(ref: string): Promise<Comment[]> {
  const issue = await findIssue(ref)
  const [list, files] = await Promise.all([
    rows(pool, `${SELECT} WHERE c.task_id = $1 AND c.deleted_at IS NULL ORDER BY c.created_at`, [issue.id]),
    rows(pool, `SELECT f.id, f.name, f.content_type, f.size_bytes, f.uploaded_by, ${ADMIN_NAME('f.uploaded_by')} AS uploader_name, f.comment_id, f.created_at
                  FROM task_attachments f WHERE f.task_id = $1 AND f.comment_id IS NOT NULL`, [issue.id]),
  ])
  return list.map(r => toComment(r, files))
}

async function loadComment(id: string): Promise<Comment> {
  const r = await one(pool, `${SELECT} WHERE c.id = $1`, [id])
  if (!r) throw new TaskError(404, 'commentNotFound')
  return toComment(r)
}

export async function addComment(actorId: string, ref: string, input: { body: string; mentions?: string[] }): Promise<Comment> {
  const body = input.body.trim()
  if (!body) throw new TaskError(400, 'commentEmpty')
  const issue = await findIssue(ref)
  const mentions = await mentionIds(body, input.mentions)
  const id = await tx(async db => {
    const r = await one<{ id: string }>(db, `INSERT INTO task_comments (task_id, author_id, body, mentions) VALUES ($1, $2, $3, $4) RETURNING id`, [issue.id, actorId, body, mentions])
    await logActivity(db, [{ taskId: issue.id, actorId, kind: 'comment', meta: { action: 'add', commentId: r!.id } }])
    await addWatchers(db, issue.id, [actorId])
    return r!.id
  })
  const ref3 = { id: issue.id, key: issue.key, title: issue.title }
  await notifyTask('mentioned', ref3, mentions, { actorId, body })
  const others = (await watcherIds(issue.id)).filter(w => !mentions.includes(w))
  await notifyTask('comment', ref3, others, { actorId, body })
  return loadComment(id)
}

async function ownComment(actorId: string, id: string): Promise<{ task_id: string; mentions: string[] }> {
  const r = await one<{ task_id: string; author_id: string | null; mentions: string[] }>(pool, `SELECT task_id, author_id, mentions FROM task_comments WHERE id = $1 AND deleted_at IS NULL`, [id])
  if (!r) throw new TaskError(404, 'commentNotFound')
  if (r.author_id !== actorId) throw new TaskError(403, 'commentNotAuthor')
  return r
}

/** The author edits their comment; only people newly mentioned are told. */
export async function editComment(actorId: string, id: string, input: { body: string; mentions?: string[] }): Promise<Comment> {
  const body = input.body.trim()
  if (!body) throw new TaskError(400, 'commentEmpty')
  const cur = await ownComment(actorId, id)
  const mentions = await mentionIds(body, input.mentions)
  await pool.query(`UPDATE task_comments SET body = $2, mentions = $3, edited_at = now() WHERE id = $1`, [id, body, mentions])
  const fresh = mentions.filter(m => !(cur.mentions ?? []).includes(m))
  if (fresh.length) {
    const issue = await findIssue(cur.task_id)
    await notifyTask('mentioned', { id: issue.id, key: issue.key, title: issue.title }, fresh, { actorId, body })
  }
  return loadComment(id)
}

/** The author removes their comment (kept, marked deleted). */
export async function deleteComment(actorId: string, id: string): Promise<void> {
  const cur = await ownComment(actorId, id)
  await pool.query(`UPDATE task_comments SET deleted_at = now() WHERE id = $1`, [id])
  await logActivity(pool, [{ taskId: cur.task_id, actorId, kind: 'comment', meta: { action: 'remove', commentId: id } }])
}
