// One history contract for every conversation view. GET <messages>?limit=50 is the newest page; the page above it is
// ?limit=50&before=<nextCursor>. The answer: { messages (oldest first), hasMore, nextCursor }. The cursor is the oldest
// message's id, resolved to its (created_at, id) key, so new messages and live events never shift or repeat a page.
// No ?limit and no ?before: the route answers in its old shape. Pure: safe on the client and the server.

export const HISTORY_PAGE = 50
export const HISTORY_MAX = 100

export interface HistoryQuery {
  before: string | null
  limit: number
}

export interface HistoryPage<T> {
  messages: T[]
  hasMore: boolean
  nextCursor: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** null: not a paged request (the route's old shape). 'bad': an invalid limit or cursor. `opaque` allows a provider's cursor. */
export function readHistoryQuery(sp: URLSearchParams, opts: { cursor?: 'uuid' | 'opaque' } = {}): HistoryQuery | null | 'bad' {
  const rawLimit = sp.get('limit')
  const before = sp.get('before')
  if (rawLimit == null && before == null) return null
  const limit = rawLimit == null || rawLimit === '' ? HISTORY_PAGE : Number(rawLimit)
  if (!Number.isInteger(limit) || limit < 1) return 'bad'
  if (before) {
    if (before.length > 512) return 'bad'
    if ((opts.cursor ?? 'uuid') === 'uuid' && !UUID.test(before)) return 'bad'
  }
  return { before: before || null, limit: Math.min(limit, HISTORY_MAX) }
}

/** SQL for rows older than the cursor row (same table, same scope). `p` is the cursor's parameter number. */
export function olderThanCursor(table: string, alias: string, p: number, scope = ''): string {
  return `(${alias}.created_at, ${alias}.id) < (SELECT c.created_at, c.id FROM ${table} c WHERE c.id = $${p}${scope ? ` AND ${scope}` : ''})`
}

/** Rows fetched newest first with one extra (LIMIT limit + 1) into a page, oldest first. */
export function toHistoryPage<T>(newestFirst: T[], limit: number, idOf: (row: T) => string): HistoryPage<T> {
  const hasMore = newestFirst.length > limit
  const messages = newestFirst.slice(0, limit).reverse()
  return { messages, hasMore, nextCursor: hasMore && messages.length ? idOf(messages[0]) : null }
}

/** An older page in front of what is held, minus anything already there (a live event, an overlapping page). */
export function prependOlder<T>(held: T[], older: T[], key: (m: T) => string): T[] {
  const have = new Set(held.map(key))
  const fresh = older.filter(m => !have.has(key(m)))
  return fresh.length ? [...fresh, ...held] : held
}

/** The query string for a page: the newest with no cursor. */
export function historyParams(cursor: string | null, limit = HISTORY_PAGE): string {
  return `limit=${limit}${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`
}
