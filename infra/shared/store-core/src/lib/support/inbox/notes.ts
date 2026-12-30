import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { publishSupportEvent } from '../events'
import type { SupportNote } from '../inbox-types'

const toNote = (r: any): SupportNote => ({
  id: r.id,
  sessionId: r.session_id,
  adminId: r.admin_id ?? null,
  adminName: r.admin_name ?? null,
  body: r.body,
  createdAt: new Date(r.created_at).toISOString(),
})

/** Internal notes on a chat, oldest first. */
export async function listNotes(sessionId: string): Promise<SupportNote[]> {
  const rows = await queryMany(`SELECT * FROM support_notes WHERE session_id = $1 ORDER BY created_at, id`, [sessionId])
  return rows.map(toNote)
}

export async function addNote(sessionId: string, agent: { adminId: string; name: string }, body: string): Promise<SupportNote> {
  const row = await queryOne(
    `INSERT INTO support_notes (session_id, admin_id, admin_name, body) VALUES ($1, $2, $3, $4) RETURNING *`,
    [sessionId, agent.adminId, agent.name.slice(0, 100), body]
  )
  const note = toNote(row)
  await publishSupportEvent({ kind: 'note', sessionId, note })
  return note
}
