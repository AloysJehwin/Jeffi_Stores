import { queryMany } from '@/lib/shared/db'
import { olderThanCursor, toHistoryPage, type HistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'

const COLS = 'm.id, m.sender, m.message, m.counter_items, m.created_at'

/** A quote's thread: all of it oldest first ({ messages }), or one chat-history page of it. */
export async function listRfqMessages(rfqId: string, h: HistoryQuery | null): Promise<{ messages: any[] } | HistoryPage<any>> {
  if (!h) {
    const messages = await queryMany<any>(`SELECT ${COLS} FROM rfq_messages m WHERE m.rfq_id = $1 ORDER BY m.created_at ASC, m.id ASC`, [rfqId])
    return { messages }
  }
  const params: unknown[] = [rfqId]
  if (h.before) params.push(h.before)
  const rows = await queryMany<any>(
    `SELECT ${COLS} FROM rfq_messages m
      WHERE m.rfq_id = $1 ${h.before ? `AND ${olderThanCursor('rfq_messages', 'm', 2, 'c.rfq_id = $1')}` : ''}
      ORDER BY m.created_at DESC, m.id DESC LIMIT ${h.limit + 1}`,
    params
  )
  return toHistoryPage(rows, h.limit, r => r.id)
}
