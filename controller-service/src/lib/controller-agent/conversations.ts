import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { PageContext } from '@/lib/admin-agent/conversations'
import type { HistoryRow, KitReply } from '@/lib/admin-agent/kit'
import { olderThanCursor, toHistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'

// The controller assistant's chats (controller_agent_*): private to the member who started them.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TITLE_MAX = 160
const titleOf = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || null
const pool = () => controlPlanePool()

export interface ConversationSummary {
  id: string
  title: string | null
  shared: boolean
  last_message_at: string
  message_count: number
  channel: string
}

/** True when the conversation exists and is this member's. */
export async function ownsConversation(userId: string, id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false
  const r = await pool().query(`SELECT 1 FROM controller_agent_conversations WHERE id = $1::uuid AND user_id = $2::uuid`, [id, userId])
  return (r.rowCount ?? 0) > 0
}

/** Whether the id names a conversation of anyone's (tells "not found" from "not yours"). */
export async function conversationExists(id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false
  const r = await pool().query(`SELECT 1 FROM controller_agent_conversations WHERE id = $1::uuid`, [id])
  return (r.rowCount ?? 0) > 0
}

/** The conversation this turn writes to: the member's own, or a new one. Null = not theirs. */
export async function startTurn(userId: string, requested: string | undefined, firstMessage: string, context: PageContext | null): Promise<string | null> {
  if (requested) {
    if (await ownsConversation(userId, requested)) {
      await pool().query(`UPDATE controller_agent_conversations SET last_message_at = now() WHERE id = $1::uuid`, [requested])
      return requested
    }
    if (await conversationExists(requested)) return null
  }
  const id = requested && UUID_RE.test(requested) ? requested : crypto.randomUUID()
  await pool().query(`INSERT INTO controller_agent_conversations (id, user_id, title, context) VALUES ($1::uuid, $2::uuid, $3, $4::jsonb)`, [
    id,
    userId,
    titleOf(firstMessage),
    JSON.stringify(context ?? {}),
  ])
  return id
}

export async function addUserMessage(userId: string, conversationId: string, content: string, retry = false): Promise<void> {
  if (retry) {
    const last = (await pool().query(`SELECT role, content FROM controller_agent_messages WHERE conversation_id = $1::uuid ORDER BY created_at DESC LIMIT 1`, [conversationId])).rows[0]
    if (last?.role === 'user' && last.content === content) return
  }
  await pool().query(`INSERT INTO controller_agent_messages (user_id, conversation_id, role, content) VALUES ($1::uuid, $2::uuid, 'user', $3)`, [userId, conversationId, content])
}

export async function loadHistory(conversationId: string, limit: number): Promise<HistoryRow[]> {
  const r = await pool().query(
    `SELECT role, content, tool_calls FROM (
       SELECT role, content, tool_calls, created_at FROM controller_agent_messages
        WHERE conversation_id = $1::uuid
        ORDER BY created_at DESC
        LIMIT $2
     ) h ORDER BY created_at ASC`,
    [conversationId, limit]
  )
  return r.rows
}

export async function saveReply(userId: string, conversationId: string, r: KitReply): Promise<void> {
  await pool().query(
    `INSERT INTO controller_agent_messages (user_id, conversation_id, role, content, tool_calls, ui_blocks, proposed_actions, pickers)
     VALUES ($1::uuid, $2::uuid, 'assistant', $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb)`,
    [userId, conversationId, r.content, JSON.stringify(r.toolCalls), JSON.stringify(r.uiBlocks), JSON.stringify(r.proposedActions), JSON.stringify(r.pickers)]
  )
}

export async function listConversations(userId: string, limit: number): Promise<ConversationSummary[]> {
  const r = await pool().query(
    `SELECT c.id::text, c.title, false AS shared, c.last_message_at::text, c.channel,
            (SELECT count(*)::int FROM controller_agent_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM controller_agent_conversations c
      WHERE c.user_id = $1::uuid
      ORDER BY c.last_message_at DESC
      LIMIT $2`,
    [userId, limit]
  )
  return r.rows
}

export async function conversationTitle(id: string): Promise<string | null> {
  const r = await pool().query(`SELECT title FROM controller_agent_conversations WHERE id = $1::uuid`, [id])
  return r.rows[0]?.title ?? null
}

export async function listMessages(id: string) {
  const r = await pool().query(
    `SELECT id::text, role, content, tool_calls, ui_blocks, proposed_actions, pickers, created_at::text
       FROM controller_agent_messages
      WHERE conversation_id = $1::uuid
      ORDER BY created_at ASC`,
    [id]
  )
  return r.rows
}

/** One page of a chat, newest first in the query and oldest first in the answer (lib/shared/chat-history). */
export async function messagesPage(id: string, q: HistoryQuery) {
  const params: unknown[] = [id]
  let where = 'm.conversation_id = $1::uuid'
  if (q.before) {
    params.push(q.before)
    where += ` AND ${olderThanCursor('controller_agent_messages', 'm', params.length, 'c.conversation_id = $1::uuid')}`
  }
  params.push(q.limit + 1)
  const r = await pool().query(
    `SELECT m.id::text, m.role, m.content, m.tool_calls, m.ui_blocks, m.proposed_actions, m.pickers, m.created_at::text
       FROM controller_agent_messages m
      WHERE ${where}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT $${params.length}`,
    params
  )
  return toHistoryPage(r.rows, q.limit, (row: { id: string }) => row.id)
}

/** Owner-only rename; false when the conversation isn't the member's. */
export async function updateConversation(userId: string, id: string, patch: { title?: string }): Promise<boolean> {
  if (!UUID_RE.test(id)) return false
  if (patch.title === undefined) return ownsConversation(userId, id)
  const r = await pool().query(`UPDATE controller_agent_conversations SET title = $3, updated_at = now() WHERE id = $1::uuid AND user_id = $2::uuid`, [id, userId, titleOf(patch.title)])
  return (r.rowCount ?? 0) > 0
}

/** Messages go with it (ON DELETE CASCADE). */
export async function deleteConversation(userId: string, id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false
  const r = await pool().query(`DELETE FROM controller_agent_conversations WHERE id = $1::uuid AND user_id = $2::uuid`, [id, userId])
  return (r.rowCount ?? 0) > 0
}
