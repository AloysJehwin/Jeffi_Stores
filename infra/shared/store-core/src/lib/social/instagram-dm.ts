import { META_GRAPH } from '@/lib/catalog/meta'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { authFor } from './accounts'
import { resilientFetch } from '@jeffi/resilience'

// Instagram Direct conversations of the connected professional account, read live from Meta through the
// connected Page's token (Facebook Login); nothing is stored. Conversations API:
// https://developers.facebook.com/docs/messenger-platform/instagram/features/conversations-api
// Send API (POST /{page-id}/messages) and the 24-hour standard messaging window:
// https://developers.facebook.com/docs/messenger-platform/instagram/features/send-message

/** Permissions Instagram messaging needs through Facebook Login; connections made before they were asked for lack them. */
export const IG_DM_SCOPES = ['instagram_manage_messages', 'pages_manage_metadata']
export const RECONNECT_MESSAGE = 'Reconnect Facebook in Accounts to allow Instagram messages'
export const DM_WINDOW_MS = 24 * 3_600_000
/** Instagram text messages are capped at 1000 bytes (UTF-8). */
export const DM_MAX_BYTES = 1000
const CACHE_MS = 30_000

export class DmError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

export interface DmMessage {
  id: string
  text: string | null
  fromId: string | null
  fromName: string | null
  mine: boolean
  createdAt: string | null
  hasAttachment: boolean
}
export interface DmThread {
  id: string
  withId: string | null
  withName: string | null
  updatedAt: string | null
  lastText: string | null
  /** Whether the customer wrote in the last 24 hours, so a reply is allowed. */
  windowOpen: boolean
  windowClosesAt: string | null
  messages?: DmMessage[]
  /** Older messages exist above `messages`; `nextCursor` is Meta's cursor for them (chat-history contract). */
  hasMore?: boolean
  nextCursor?: string | null
}
export interface DmOverview {
  state: 'ready' | 'not_connected' | 'reconnect'
  missingScopes: string[]
  threads: DmThread[]
  error?: string
}

interface Conn {
  token: string
  pageId: string
  igId: string
}

const GRAPH_TIMEOUT_MS = 20_000

async function graph(path: string, token: string, opts: { method?: 'GET' | 'POST'; params?: Record<string, string>; json?: unknown } = {}): Promise<any> {
  const method = opts.method ?? 'GET'
  const qs = new URLSearchParams({ ...(opts.params ?? {}), ...(method === 'GET' ? { access_token: token } : {}) })
  // Meta can deliver a message and still not answer: never leave the reply box waiting.
  const res = await resilientFetch('meta-graph:social', method === 'GET' ? `${META_GRAPH}/${path}?${qs}` : `${META_GRAPH}/${path}`, {
    method,
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(opts.json ?? {}) } : {}),
  }, { timeoutMs: 0 }).catch(e => {
    if (e?.name === 'TimeoutError') throw new DmError(method === 'POST' ? 'Instagram did not confirm in time. Open the conversation again to check whether it was sent.' : 'Instagram did not answer in time. Try again.', 504)
    throw e
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) {
    const code = Number(json?.error?.code)
    // 10 / 200-299: a permission is missing; 190: the token is no longer valid.
    if (code === 10 || code === 190 || (code >= 200 && code < 300)) throw new DmError(RECONNECT_MESSAGE, 409)
    throw new DmError(`Instagram: ${json?.error?.message ?? `HTTP ${res.status}`}`, res.ok ? 400 : res.status)
  }
  return json
}

/** Scopes the connection lacks; null when none were recorded (a connection made before grants were stored, or the flagship's env token). */
async function missingScopes(tenantId: string | null): Promise<string[]> {
  const rows = await getTenantSocialAccounts(tenantId ?? PLATFORM_TENANT_ID).catch(() => [])
  const row = rows.find(r => r.provider === 'facebook') ?? rows.find(r => r.provider === 'instagram')
  const granted = row?.granted_scopes
  return granted ? IG_DM_SCOPES.filter(s => !granted.includes(s)) : []
}

async function connect(tenantId: string | null): Promise<Conn | null> {
  const [fb, ig] = await Promise.all([authFor(tenantId, 'facebook'), authFor(tenantId, 'instagram')])
  if (!ig?.targetId || !fb?.targetId) return null
  return { token: ig.accessToken, pageId: fb.targetId, igId: ig.targetId }
}

const asMessage = (m: any, igId: string): DmMessage => ({
  id: String(m.id),
  text: m.message ?? null,
  fromId: m.from?.id ?? null,
  fromName: m.from?.username ?? m.from?.name ?? null,
  mine: m.from?.id === igId,
  createdAt: m.created_time ?? null,
  hasAttachment: !!(m.attachments?.data?.length || m.shares?.data?.length || m.sticker),
})

/** The window opens when the customer writes and closes 24 hours later; newest message first in `messages`. */
export function windowOf(messages: DmMessage[], now = Date.now()): { open: boolean; closesAt: string | null } {
  const last = messages.find(m => !m.mine && m.createdAt)
  if (!last?.createdAt) return { open: false, closesAt: null }
  const closes = new Date(last.createdAt).getTime() + DM_WINDOW_MS
  return { open: closes > now, closesAt: new Date(closes).toISOString() }
}

function asThread(c: any, igId: string, withMessages: boolean): DmThread {
  const messages = ((c.messages?.data ?? []) as any[]).map(m => asMessage(m, igId))
  const other = ((c.participants?.data ?? []) as any[]).find(p => p.id !== igId) ?? null
  const win = windowOf(messages)
  return {
    id: String(c.id),
    withId: other?.id ?? messages.find(m => !m.mine)?.fromId ?? null,
    withName: other?.username ?? other?.name ?? messages.find(m => !m.mine)?.fromName ?? null,
    updatedAt: c.updated_time ?? null,
    lastText: messages[0]?.text ?? (messages[0]?.hasAttachment ? 'Attachment' : null),
    windowOpen: win.open,
    windowClosesAt: win.closesAt,
    ...(withMessages ? { messages: [...messages].reverse(), ...olderOf(c.messages) } : {}),
  }
}

// Meta pages a conversation's messages newest first; `after` is the page of older ones.
const olderOf = (page: any): { hasMore: boolean; nextCursor: string | null } => {
  const after = page?.paging?.next ? page?.paging?.cursors?.after ?? null : null
  return { hasMore: !!after, nextCursor: after }
}

const MESSAGE_FIELDS = 'id,message,from,created_time,attachments,shares,sticker'
const cache = new Map<string, { at: number; value: DmOverview }>()
const cacheKey = (tenantId: string | null) => tenantId ?? PLATFORM_TENANT_ID
export const clearDmCache = () => cache.clear()

/** Recent Instagram conversations (newest first), with a short in-memory cache. */
export async function loadDmThreads(tenantId: string | null): Promise<DmOverview> {
  const conn = await connect(tenantId)
  if (!conn) return { state: 'not_connected', missingScopes: [], threads: [] }
  const missing = await missingScopes(tenantId)
  if (missing.length) return { state: 'reconnect', missingScopes: missing, threads: [] }
  const hit = cache.get(cacheKey(tenantId))
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value
  let value: DmOverview
  try {
    const j = await graph(`${conn.pageId}/conversations`, conn.token, {
      params: { platform: 'instagram', fields: `id,updated_time,participants,messages.limit(5){${MESSAGE_FIELDS}}`, limit: '25' },
    })
    value = { state: 'ready', missingScopes: [], threads: ((j.data ?? []) as any[]).map(c => asThread(c, conn.igId, false)) }
  } catch (e) {
    if (e instanceof DmError && e.status === 409) return { state: 'reconnect', missingScopes: [], threads: [], error: e.message }
    return { state: 'ready', missingScopes: [], threads: [], error: e instanceof Error ? e.message : 'Could not load messages' }
  }
  cache.set(cacheKey(tenantId), { at: Date.now(), value })
  return value
}

async function readThread(conn: Conn, threadId: string): Promise<DmThread> {
  const c = await graph(threadId, conn.token, {
    params: { fields: `id,updated_time,participants,messages.limit(50){${MESSAGE_FIELDS}}` },
  })
  return asThread(c, conn.igId, true)
}

/** One conversation with its latest messages (oldest first). */
export async function loadDmThread(tenantId: string | null, threadId: string): Promise<DmThread> {
  const conn = await connect(tenantId)
  if (!conn) throw new DmError('Instagram is not connected', 409)
  if ((await missingScopes(tenantId)).length) throw new DmError(RECONNECT_MESSAGE, 409)
  return readThread(conn, threadId)
}

/** The page of messages above `after` (Meta's cursor), oldest first. Read with the store's own token, so only its own conversations. */
export async function loadDmOlder(tenantId: string | null, threadId: string, after: string, limit = 50): Promise<{ messages: DmMessage[]; hasMore: boolean; nextCursor: string | null }> {
  const conn = await connect(tenantId)
  if (!conn) throw new DmError('Instagram is not connected', 409)
  if ((await missingScopes(tenantId)).length) throw new DmError(RECONNECT_MESSAGE, 409)
  const j = await graph(`${threadId}/messages`, conn.token, { params: { fields: MESSAGE_FIELDS, limit: String(limit), after } })
  const messages = ((j.data ?? []) as any[]).map(m => asMessage(m, conn.igId)).reverse()
  return { messages, ...olderOf(j) }
}

/** Replies in a conversation. The recipient comes from the conversation itself, never from the caller. */
export async function sendDm(tenantId: string | null, threadId: string, text: string): Promise<{ messageId: string | null }> {
  const body = text.trim()
  if (!body) throw new DmError('Write a message', 400)
  if (Buffer.byteLength(body, 'utf8') > DM_MAX_BYTES) throw new DmError(`Messages are limited to ${DM_MAX_BYTES} bytes (about 1000 characters)`, 400)
  const conn = await connect(tenantId)
  if (!conn) throw new DmError('Instagram is not connected', 409)
  if ((await missingScopes(tenantId)).length) throw new DmError(RECONNECT_MESSAGE, 409)
  // The conversation must belong to this Page's Instagram account: it is read with the store's own token.
  const thread = await readThread(conn, threadId)
  if (!thread.withId) throw new DmError('Could not find who to reply to', 404)
  if (!thread.windowOpen) throw new DmError('This conversation is outside the 24-hour messaging window. You can reply once the customer writes again.', 409)
  const r = await graph(`${conn.pageId}/messages`, conn.token, {
    method: 'POST',
    json: { recipient: { id: thread.withId }, message: { text: body }, messaging_type: 'RESPONSE' },
  })
  cache.delete(cacheKey(tenantId))
  return { messageId: r?.message_id ?? null }
}
