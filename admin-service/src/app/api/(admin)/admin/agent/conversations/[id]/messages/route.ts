import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { conversationAccess, conversationMeta } from '@/lib/admin-agent/conversations'
import { adminApi } from '@/lib/i18n/api-text'
import { olderThanCursor, readHistoryQuery, toHistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'

export const dynamic = 'force-dynamic'

interface MessageRow {
  id: string
  role: string
  content: string
  tool_calls: any
  ui_blocks: any
  proposed_actions: any
  pickers: any
  created_at: string
}

const COLS = 'm.id::text, m.role, m.content, m.tool_calls, m.ui_blocks, m.proposed_actions, m.pickers, m.created_at::text'

/** ?limit (and ?before) pages newest first (lib/shared/chat-history); without them, every message as before. */
async function messagesOf(id: string, q: HistoryQuery | null) {
  if (!q) return { messages: await queryMany<MessageRow>(`SELECT ${COLS} FROM admin_agent_messages m WHERE m.conversation_id = $1::uuid ORDER BY m.created_at ASC`, [id]) }
  const params: unknown[] = [id]
  let where = 'm.conversation_id = $1::uuid'
  if (q.before) {
    params.push(q.before)
    where += ` AND ${olderThanCursor('admin_agent_messages', 'm', params.length, 'c.conversation_id = $1::uuid')}`
  }
  params.push(q.limit + 1)
  const rows = await queryMany<MessageRow>(`SELECT ${COLS} FROM admin_agent_messages m WHERE ${where} ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length}`, params)
  return toHistoryPage(rows, q.limit, r => r.id)
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'agent:read')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const q = readHistoryQuery(req.nextUrl.searchParams)
  if (q === 'bad') return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })

  // Own chats, or one another admin has shared (read-only).
  const access = await conversationAccess(admin.adminId, id)
  if (access === 'none') return NextResponse.json({ error: await adminApi('conversationNotFound') }, { status: 404 })
  if (access === 'denied') return NextResponse.json({ error: await adminApi('notYourConversation') }, { status: 403 })

  const page = await messagesOf(id, q)
  const meta = await conversationMeta(id)
  return NextResponse.json({
    ...page,
    title: meta?.title ?? null,
    shared: meta?.shared ?? false,
    readOnly: access === 'shared',
    ownerName: access === 'shared' ? (meta?.owner_name ?? null) : null,
  })
}
