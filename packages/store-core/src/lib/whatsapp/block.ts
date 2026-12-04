import 'server-only'
import { query } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantSender, PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import { MetaGraphError, blockUsers } from '@/lib/messaging/meta-graph'
import { reportMetaAuthError } from '@/lib/messaging/meta-token'
import { chatPhone } from '@/lib/support/inbox/common'
import { InboxError } from '@/lib/support/inbox/errors'
import { emitSession, type SessionRow } from '@/lib/support/sessions'

// Block or unblock the chat's contact on the store's own WhatsApp number (Meta block_users).

async function metaSender(): Promise<{ token: string; phoneId: string }> {
  const tid = await billingTenantId()
  const own = await getTenantSender(tid, 'whatsapp', 'customer')
  const c = own ? (own.provider === 'meta' ? { token: own.config.access_token, phoneId: own.config.phone_number_id } : null) : tid === PLATFORM_TENANT_ID ? { token: process.env.META_WHATSAPP_TOKEN, phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID } : null
  if (!c?.token || !c.phoneId) throw new InboxError('This store has no WhatsApp number connected through Meta.', 409, 'no_meta_sender')
  return { token: c.token, phoneId: c.phoneId }
}

export async function setContactBlocked(session: SessionRow, blocked: boolean, adminId: string): Promise<void> {
  if (session.channel !== 'whatsapp' || session.wa_provider !== 'meta') throw new InboxError('Blocking only works in WhatsApp chats on the store number.', 400, 'not_meta')
  const raw = await chatPhone(session)
  const digits = raw?.replace(/\D/g, '')
  if (!digits) throw new InboxError('This chat has no WhatsApp number.', 400)
  const phone = `+${digits}`
  const { token, phoneId } = await metaSender()
  try {
    await blockUsers(phoneId, token, [phone], blocked)
  } catch (err) {
    await reportMetaAuthError(err)
    if (err instanceof MetaGraphError) throw new InboxError(err.message, 502)
    throw err
  }
  await query(
    `INSERT INTO wa_contacts (phone, blocked_at, blocked_by) VALUES ($1, $2::timestamptz, $3::uuid)
     ON CONFLICT (phone) DO UPDATE SET blocked_at = EXCLUDED.blocked_at, blocked_by = EXCLUDED.blocked_by`,
    [phone, blocked ? new Date().toISOString() : null, blocked ? adminId : null]
  )
  await emitSession(session.id)
}
