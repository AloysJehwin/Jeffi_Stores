import { randomUUID } from 'crypto'
import { UPLOAD_TYPES, dispositionFor, kindFromType, magicOk, normalizeType } from '@/lib/team-hub/uploads'
import { logActivity } from './activity'
import { TaskError } from './errors'
import { ADMIN_NAME, findIssue, iso, one, person, pool, rows } from './sql'
import type { Attachment } from './types'

// Files on an issue or one of its comments. The bucket is world-readable, so the key is random and private and a
// reader only ever gets a short-lived signed link (the download route checks tasks:read first).

export const MAX_ATTACHMENT_MB = 25
const MAX_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024
const LINK_TTL = 300

const SELECT = `SELECT f.id, f.name, f.content_type, f.size_bytes, f.uploaded_by, ${ADMIN_NAME('f.uploaded_by')} AS uploader_name, f.comment_id, f.created_at
  FROM task_attachments f`

export const toAttachment = (r: any): Attachment => ({
  id: r.id,
  name: r.name,
  contentType: r.content_type ?? null,
  sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
  uploadedBy: person(r.uploaded_by, r.uploader_name),
  commentId: r.comment_id ?? null,
  createdAt: iso(r.created_at) ?? '',
})

export async function listAttachments(ref: string): Promise<Attachment[]> {
  const issue = await findIssue(ref)
  return (await rows(pool, `${SELECT} WHERE f.task_id = $1 ORDER BY f.created_at`, [issue.id])).map(toAttachment)
}

/** Stores one upload after type, size (25 MB) and magic-byte checks. */
export async function addAttachment(actorId: string, ref: string, file: File, commentId?: string | null): Promise<Attachment> {
  const issue = await findIssue(ref)
  if (commentId && !(await one(pool, `SELECT 1 FROM task_comments WHERE id = $1 AND task_id = $2 AND deleted_at IS NULL`, [commentId, issue.id]))) {
    throw new TaskError(400, 'commentNotFound')
  }
  const type = normalizeType(file.type, file.name)
  const info = UPLOAD_TYPES[type]
  if (!info) throw new TaskError(400, 'attachmentType')
  if (!file.size) throw new TaskError(400, 'attachmentEmpty')
  const max = Math.min(info.max, MAX_BYTES)
  if (file.size > max) throw new TaskError(400, 'attachmentTooLarge', { mb: Math.round(max / (1024 * 1024)) })
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!magicOk(type, bytes.subarray(0, 1024))) throw new TaskError(400, 'attachmentMismatch')
  const { putObjectBuffer } = await import('@/lib/shared/s3')
  const key = await putObjectBuffer(`tasks/${issue.id}/${randomUUID()}.${info.ext}`, bytes, type)
  const name = (file.name || 'file').slice(0, 200)
  const r = await one<{ id: string }>(
    pool,
    `INSERT INTO task_attachments (task_id, comment_id, uploaded_by, name, storage_key, content_type, size_bytes) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [issue.id, commentId ?? null, actorId, name, key, type, file.size]
  )
  await logActivity(pool, [{ taskId: issue.id, actorId, kind: 'attachment', newValue: name, meta: { action: 'add', attachmentId: r!.id } }])
  return toAttachment(await one(pool, `${SELECT} WHERE f.id = $1`, [r!.id]))
}

/** A signed GET link that lives five minutes. */
export async function attachmentLink(id: string): Promise<string> {
  const r = await one<{ name: string; storage_key: string; content_type: string | null }>(pool, `SELECT name, storage_key, content_type FROM task_attachments WHERE id = $1`, [id])
  if (!r) throw new TaskError(404, 'attachmentNotFound')
  const type = r.content_type ?? ''
  const { presignObjectGet } = await import('@/lib/shared/s3')
  return presignObjectGet(r.storage_key, LINK_TTL, { disposition: dispositionFor({ name: r.name, type, kind: kindFromType(type) }) })
}

export async function deleteAttachment(actorId: string, id: string): Promise<void> {
  const r = await one<{ task_id: string; name: string; storage_key: string }>(pool, `DELETE FROM task_attachments WHERE id = $1 RETURNING task_id, name, storage_key`, [id])
  if (!r) throw new TaskError(404, 'attachmentNotFound')
  await logActivity(pool, [{ taskId: r.task_id, actorId, kind: 'attachment', oldValue: r.name, meta: { action: 'remove', attachmentId: id } }])
  await deleteStoredObjects([r.storage_key])
}

/** Best effort: a file left behind keeps its unguessable key and no row points at it. */
export async function deleteStoredObjects(keys: string[]): Promise<void> {
  if (!keys.length) return
  const { deleteObjectKey } = await import('@/lib/shared/s3')
  await Promise.all(keys.map(k => deleteObjectKey(k).catch(err => console.error('[tasks attachments] delete', err))))
}
