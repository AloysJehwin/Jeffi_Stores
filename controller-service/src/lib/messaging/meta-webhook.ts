import 'server-only'
import { cloudErrorText, cloudInboundMedia, cloudWebhookChanges, type CloudInboundMessage, type CloudWebhookChange } from '@jeffi/api-contracts'
import { query } from '@/lib/shared/db'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { findMetaSender, hasOwnAudienceSender, updateSenderMeta, PLATFORM_TENANT_ID, type TenantSender } from '@/lib/messaging/tenant-senders'
import { onInboxMessage } from '@/lib/support/wa-ai'
import { editMessageByProviderSid, revokeMessageByProviderSid } from '@/lib/support/messages'
import { applyDeliveryStatus } from '@controller/lib/shared/messaging/delivery-status'
import { routeAdminWhatsApp } from '@controller/lib/admin-agent/whatsapp'
import { cloudMessagePayloads, cloudMessageText, handleInboundWhatsApp, handleWhatsAppEcho, handleWhatsAppReaction, importWhatsAppHistory, type InboundMedia } from '@controller/lib/support/inbound'
import { contactsFromCloud, locationFromCloud } from '@controller/lib/outreach/reply-media'

// The Meta Cloud API webhook for stores' own WhatsApp numbers (Settings > WhatsApp): one entry per WABA, each change
// routed to the store that owns the number (phone_number_id / waba_id on its tenant_messaging_senders row).

type MetaSender = TenantSender & { tenantId: string; status: string }
type Value = CloudWebhookChange['value']

const SKIP_TYPES = new Set(['system', 'request_welcome', 'ephemeral'])
const TEMPLATE_STATUS: Record<string, string> = { APPROVED: 'approved', REJECTED: 'rejected', PENDING: 'pending', PAUSED: 'paused', DISABLED: 'disabled', FLAGGED: 'paused' }

const digits = (v: string) => v.replace(/\D/g, '')

const isoAt = (ts: string | number | null | undefined) => {
  const secs = Number(ts)
  return Number.isFinite(secs) && secs > 0 ? new Date(secs * 1000).toISOString() : null
}

/** A customer's edit or delete (message type 'edit' / 'revoke'): applied to the stored message, never stored as a new one. */
async function applyEditOrRevoke(m: CloudInboundMessage): Promise<boolean> {
  if (m.type !== 'edit' && m.type !== 'revoke') return false
  const src: any = m.type === 'edit' ? m.edit : m.revoke
  const original = src?.original_message_id ?? src?.message_id ?? m.context?.id
  if (!original) return true
  const at = isoAt(m.timestamp)
  try {
    if (m.type === 'edit') await editMessageByProviderSid(String(original), cloudMessageText({ ...(m.edit?.message ?? {}), id: m.id, from: m.from, timestamp: m.timestamp, type: m.edit?.message?.type ?? 'text' } as CloudInboundMessage), at)
    else await revokeMessageByProviderSid(String(original), at)
  } catch (err) {
    console.error(`[meta-whatsapp] ${m.type} failed`, err instanceof Error ? err.message : err)
  }
  return true
}

/** Runs in the store's tenant context; the flagship has none. false when the store is gone. */
async function inTenant(tenantId: string, fn: () => Promise<void>): Promise<boolean> {
  if (tenantId === PLATFORM_TENANT_ID) {
    await fn()
    return true
  }
  const ctx = await lookupTenantContextById(tenantId).catch(() => null)
  if (!ctx) return false
  await runWithTenantContext(ctx, fn)
  return true
}

const mediaOf = (m: CloudInboundMessage): InboundMedia[] => {
  const media = cloudInboundMedia(m)
  return media ? [{ ref: media.id, mime: media.mime, filename: media.filename ?? null, kind: m.type }] : []
}

export async function handleMetaEntry(entry: { id?: string } & Record<string, unknown>): Promise<void> {
  const wabaId = entry?.id ? String(entry.id) : ''
  for (const change of cloudWebhookChanges(entry)) {
    try {
      await handleChange(wabaId, change)
    } catch (err) {
      console.error(`[meta-whatsapp] ${change.field} failed`, err instanceof Error ? err.message : err)
    }
  }
}

async function handleChange(wabaId: string, { field, value }: CloudWebhookChange): Promise<void> {
  switch (field) {
    case 'messages':
    case 'smb_message_echoes':
    case 'history':
    case 'smb_app_state_sync': {
      const phoneNumberId = value.metadata?.phone_number_id
      const sender = await findMetaSender({ phoneNumberId: phoneNumberId ? String(phoneNumberId) : null, wabaId: phoneNumberId ? null : wabaId })
      if (!sender) {
        console.error(`[meta-whatsapp] ${field}: no store for number ${phoneNumberId ?? wabaId}`)
        return
      }
      // The platform team's own number: messages go to the Team WhatsApp inbox only; echoes, history and app sync
      // belong to a store inbox, so they stop here.
      if (sender.audience === 'team') {
        if (field === 'messages') await onTeamMessages(value)
        return
      }
      const ran = await inTenant(sender.tenantId, () => (field === 'messages' ? onMessages(value, sender) : field === 'smb_message_echoes' ? onEchoes(value) : field === 'history' ? onHistory(value, sender) : onStateSync(value, sender)))
      if (!ran) console.error(`[meta-whatsapp] ${field}: store ${sender.tenantId} not found`)
      return
    }
    case 'message_template_status_update':
    case 'template_category_update': {
      const sender = await findMetaSender({ wabaId })
      if (!sender) return
      await inTenant(sender.tenantId, () => (field === 'template_category_update' ? onTemplateCategory(value) : onTemplateStatus(value)))
      return
    }
    case 'account_update':
    case 'phone_number_quality_update':
    case 'phone_number_name_update': {
      const sender = await findMetaSender({ wabaId })
      if (!sender) return
      const v = value as Record<string, any>
      const event = String(v.event ?? v.decision ?? '')
      await updateSenderMeta(sender.tenantId, 'whatsapp', sender.audience, {
        last_event: `${field}${event ? `:${event}` : ''}`,
        last_event_at: new Date().toISOString(),
        ...(field === 'phone_number_quality_update' ? { quality_event: event, ...(v.current_limit ? { messaging_limit: String(v.current_limit) } : {}) } : {}),
        ...(field === 'phone_number_name_update' && v.decision ? { name_status: String(v.decision) } : {}),
      }).catch(() => {})
      return
    }
  }
}

async function onMessages(value: Value, sender: MetaSender): Promise<void> {
  for (const st of value.statuses ?? []) {
    const error = st.errors?.[0] ? cloudErrorText(st.errors[0]) : null
    await applyDeliveryStatus({ providerSid: st.id, status: st.status, provider: 'meta', error })
  }
  if (!value.messages?.length) return
  const separateAdminNumber = await hasOwnAudienceSender(sender.tenantId, 'whatsapp', 'admin')
  for (const m of value.messages) {
    if (m.type === 'reaction') {
      await handleWhatsAppReaction({ targetSid: m.reaction?.message_id, emoji: m.reaction?.emoji, side: 'customer' }).catch(err => console.error('[meta-whatsapp] reaction failed', err instanceof Error ? err.message : err))
      continue
    }
    if (await applyEditOrRevoke(m)) continue
    if (SKIP_TYPES.has(m.type)) continue
    try {
      const from = `+${digits(m.from)}`
      const profileName = value.contacts?.find(c => c.wa_id === m.from)?.profile?.name ?? null
      if (profileName) {
        await query(
          `INSERT INTO wa_contacts (phone, profile_name, source, synced_at) VALUES ($1, $2, 'webhook', now())
           ON CONFLICT (phone) DO UPDATE SET profile_name = EXCLUDED.profile_name`,
          [from, profileName.slice(0, 160)]
        ).catch(() => {})
      }
      const text = cloudMessageText(m)
      const media = mediaOf(m)
      const repliedToSid = m.context?.id ?? null
      // Same rules as the Twilio webhook: an admin's verified mobile reaches the assistant on a shared number.
      if (await routeAdminWhatsApp({ providerSid: m.id, from, to: sender.sender, text, hasMedia: media.length > 0, repliedToSid, receivedOn: 'customer', separateAdminNumber })) continue
      const r = await handleInboundWhatsApp({ provider: 'meta', providerSid: m.id, from, to: sender.sender, text, profileName, media, audience: 'customer', replyToSid: repliedToSid, payloads: cloudMessagePayloads(m) })
      if (r) await onInboxMessage(r.session, r.message, { repliedToSid, phone: from, provider: 'meta' })
    } catch (err) {
      console.error('[meta-whatsapp] message failed', err instanceof Error ? err.message : err)
    }
  }
}

async function onTeamMessages(value: Value): Promise<void> {
  for (const st of value.statuses ?? []) {
    const error = st.errors?.[0] ? cloudErrorText(st.errors[0]) : null
    await applyDeliveryStatus({ providerSid: st.id, status: st.status, provider: 'meta', error })
  }
  if (!value.messages?.length) return
  const { handleTeamWhatsApp } = await import('@controller/lib/team-whatsapp/inbound')
  for (const m of value.messages) {
    if (m.type === 'reaction' || m.type === 'edit' || m.type === 'revoke' || SKIP_TYPES.has(m.type)) continue
    try {
      const profileName = value.contacts?.find(c => c.wa_id === m.from)?.profile?.name ?? null
      await handleTeamWhatsApp({ provider: 'meta', providerSid: m.id, from: `+${digits(m.from)}`, text: cloudMessageText(m), profileName, media: mediaOf(m), location: locationFromCloud(m), contacts: contactsFromCloud(m) })
    } catch (err) {
      console.error('[meta-whatsapp] team message failed', err instanceof Error ? err.message : err)
    }
  }
}

async function onEchoes(value: Value): Promise<void> {
  for (const e of value.message_echoes ?? []) {
    if (e.type === 'reaction') {
      await handleWhatsAppReaction({ targetSid: e.reaction?.message_id, emoji: e.reaction?.emoji, side: 'business' }).catch(err => console.error('[meta-whatsapp] reaction echo failed', err instanceof Error ? err.message : err))
      continue
    }
    if (await applyEditOrRevoke(e)) continue
    if (SKIP_TYPES.has(e.type)) continue
    try {
      await handleWhatsAppEcho({ providerSid: e.id, to: e.to, text: cloudMessageText(e), media: mediaOf(e), timestamp: e.timestamp, replyToSid: e.context?.id ?? null, payloads: cloudMessagePayloads(e) })
    } catch (err) {
      console.error('[meta-whatsapp] echo failed', err instanceof Error ? err.message : err)
    }
  }
}

async function onHistory(value: Value, sender: MetaSender): Promise<void> {
  await importWhatsAppHistory(value.history ?? [], { sender: sender.sender, tenantId: sender.tenantId, audience: sender.audience })
}

async function onStateSync(value: Value, sender: MetaSender): Promise<void> {
  for (const s of value.state_sync ?? []) {
    if (s.type !== 'contact' || s.action === 'remove') continue
    const phone = digits(s.contact?.phone_number ?? '')
    if (phone.length < 6) continue
    const name = (s.contact?.full_name || s.contact?.first_name || '').slice(0, 160) || null
    await query(
      `INSERT INTO wa_contacts (phone, name, source, synced_at) VALUES ($1, $2, 'app_sync', now())
       ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, source = 'app_sync', synced_at = now()`,
      [`+${phone}`, name]
    )
  }
  await updateSenderMeta(sender.tenantId, 'whatsapp', sender.audience, { sync_contacts: 'done' }).catch(() => {})
}

async function onTemplateStatus(value: Value): Promise<void> {
  const status = TEMPLATE_STATUS[String(value.event ?? '').toUpperCase()]
  const id = value.message_template_id != null ? String(value.message_template_id) : null
  const name = value.message_template_name ?? null
  if (!status || (!id && !name)) return
  await query(
    `UPDATE wa_meta_templates SET status = $3, reason = $4, checked_at = now(), updated_at = now() WHERE meta_template_id = $1 OR meta_name = $2`,
    [id, name, status, value.reason ?? null]
  ).catch(() => {})
}

/** Meta re-categorised a template (e.g. UTILITY to MARKETING): keep the stored category in step. */
async function onTemplateCategory(value: Value): Promise<void> {
  const v = value as Record<string, any>
  const category = String(v.new_category ?? '').toUpperCase().slice(0, 16)
  const id = v.message_template_id != null ? String(v.message_template_id) : null
  const name = v.message_template_name ?? null
  if (!category || (!id && !name)) return
  await query(`UPDATE wa_meta_templates SET category = $3, updated_at = now() WHERE meta_template_id = $1 OR meta_name = $2`, [id, name, category]).catch(() => {})
}
