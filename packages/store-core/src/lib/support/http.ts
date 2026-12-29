import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin, authenticateAnyUser, authenticateBusiness } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { isMetaWaChat } from '@/lib/whatsapp/scope'
import { getSessionRow, type SessionRow } from './sessions'
import type { SupportChannel, SupportMessage } from './types'

// Shared bits of the support routes: who is asking, which chat, and the pre-2.0 response shape
// that older app builds still read.

type AuthUser = NonNullable<Awaited<ReturnType<typeof authenticateAnyUser>>>
export type Admin = NonNullable<Awaited<ReturnType<typeof authenticateAdmin>>>

export const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

export async function customerChat(request: NextRequest, sessionId: string): Promise<{ user: AuthUser; session: SessionRow } | NextResponse> {
  // EventSource and sendBeacon can't set the portal header, so the business portal says so in the URL.
  const user = request.nextUrl.searchParams.get('portal') === 'business' ? await authenticateBusiness(request) : await authenticateAnyUser(request)
  if (!user) return fail(401, 'Unauthorized')
  const session = await getSessionRow(sessionId).catch(() => null)
  if (!session || session.user_id !== user.userId) return fail(404, 'Session not found')
  return { user, session }
}

export type AdminScope = 'customers:read' | 'customers:write' | 'whatsapp:read' | 'whatsapp:write'

export async function adminFor(request: NextRequest, scope: AdminScope, opts: { passive?: boolean } = {}): Promise<Admin | NextResponse> {
  const admin = await authenticateAdmin(request, opts.passive ? { passive: true } : undefined)
  if (!admin) return fail(401, 'Unauthorized')
  if (!hasScope(admin.role, admin.scopes, scope)) return fail(403, 'Insufficient permissions')
  return admin
}

/** A WhatsApp page gate on a chat: the chat must be a meta WhatsApp one, whatever the id says. */
export async function adminChat(request: NextRequest, sessionId: string, scope: AdminScope, opts: { passive?: boolean } = {}): Promise<{ admin: Admin; session: SessionRow } | NextResponse> {
  const admin = await adminFor(request, scope, opts)
  if (admin instanceof NextResponse) return admin
  const session = await getSessionRow(sessionId).catch(() => null)
  if (!session) return fail(404, 'Session not found')
  if (scope.startsWith('whatsapp:') && !isMetaWaChat(session)) return fail(404, 'Session not found')
  return { admin, session }
}

/** whatsapp:write plus the owner's credentials:write: linking the number and the store-wide AI settings. */
export function ownerOnly(admin: Admin): NextResponse | null {
  return hasScope(admin.role, admin.scopes, 'credentials:write') ? null : fail(403, 'Only the store owner can change WhatsApp')
}

export async function ownerFor(request: NextRequest): Promise<Admin | NextResponse> {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return ownerOnly(admin) ?? admin
}

export async function adminLanguage(adminId: string): Promise<string> {
  const r = await queryOne<{ support_language: string | null }>(`SELECT support_language FROM admins WHERE id = $1`, [adminId]).catch(() => null)
  return r?.support_language || 'en'
}

/** Whether this member's WhatsApp inbox translates incoming messages by itself (on unless they turned it off). */
export async function adminAutoTranslate(adminId: string): Promise<boolean> {
  const r = await Promise.resolve(queryOne<{ inbox_auto_translate: boolean | null }>(`SELECT inbox_auto_translate FROM admins WHERE id = $1`, [adminId])).catch(() => null)
  return r?.inbox_auto_translate !== false
}

/** The handover (its handoff_at) whose note this member closed in this chat, or null; the next handover shows a new one. */
export async function noteClosedFor(adminId: string, sessionId: string): Promise<string | null> {
  const r = await Promise.resolve(queryOne<{ handoff_at: string | Date | null }>(`SELECT handoff_at FROM support_note_closes WHERE admin_id = $1 AND session_id = $2`, [adminId, sessionId])).catch(() => null)
  return r?.handoff_at ? new Date(r.handoff_at).toISOString() : null
}

/** The agent as the chat shows them: name and chat language. */
export async function agentRef(admin: Admin): Promise<{ adminId: string; name: string; lang: string }> {
  const r = await queryOne<{ name: string | null; support_language: string | null }>(
    `SELECT NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), '') AS name, a.support_language
       FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
    [admin.adminId]
  ).catch(() => null)
  return { adminId: admin.adminId, name: r?.name || admin.email || 'Support', lang: r?.support_language || 'en' }
}

/** The app sends its own User-Agent; everything else is the website. */
export function clientChannel(request: NextRequest): SupportChannel {
  return /^JeffiStoresApp\//.test(request.headers.get('user-agent') ?? '') ? 'app' : 'web'
}

/** Clients built for Support 2.0 ask for the new shapes with ?v=2. */
export const isV2 = (request: NextRequest) => request.nextUrl.searchParams.get('v') === '2'

/** Pre-2.0 message shape (sender user/admin/bot, raw text). */
export function legacyMessage(m: SupportMessage) {
  return {
    id: m.id,
    sender: m.sender === 'customer' ? 'user' : m.sender === 'admin' ? 'admin' : 'bot',
    message: m.text,
    created_at: m.at,
    sender_name: m.sender === 'admin' ? m.senderName : undefined,
    is_closing: false,
  }
}

export function legacySession(s: SessionRow) {
  return { id: s.id, status: s.status, created_at: s.created_at, admin_name: s.admin_name }
}

export { sseStream } from '@/lib/shared/sse'
