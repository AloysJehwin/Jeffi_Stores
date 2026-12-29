import { NextRequest, NextResponse } from 'next/server'
import { cloudErrorText, cloudInboundMedia, cloudInboundText, cloudWebhookValues } from '@jeffi/api-contracts'
import { confirmSnsSubscription, verifySns, type SnsEnvelope } from '@controller/lib/shared/messaging/sns'
import { applyDeliveryStatus } from '@controller/lib/shared/messaging/delivery-status'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { handleInboundWhatsApp } from '@controller/lib/support/inbound'
import { handleOwnerWhatsApp } from '@controller/lib/owner-support/inbound'
import { onCustomerMessage } from '@/lib/support/agent'
import { routeAdminWhatsApp } from '@controller/lib/admin-agent/whatsapp'
import { resolveInbound } from '@controller/lib/messaging/inbound-number'
import { routeOutreachWhatsApp, routeOwnerOutreachReply } from '@controller/lib/outreach/inbound'
import { contactsFromCloud, locationFromCloud, mediaRefsFromCloud } from '@controller/lib/outreach/reply-media'
import type { TenantContext } from '@/lib/tenancy/tenant-context'
import { callService } from '@/lib/ecom/service-client'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// AWS End User Messaging events over SNS: WhatsApp messages from customers (→ support chat) and
// delivery statuses (→ ticks and message_logs), plus SMS delivery events. A store's own number
// subscribes with ?t=<tenant>.

const SMS_STATUS: Record<string, string> = {
  TEXT_SUCCESSFUL: 'sent',
  TEXT_DELIVERED: 'delivered',
  TEXT_BLOCKED: 'failed',
  TEXT_INVALID: 'failed',
  TEXT_UNREACHABLE: 'failed',
  TEXT_CARRIER_UNREACHABLE: 'failed',
  TEXT_TTL_EXPIRED: 'failed',
  TEXT_SPAM: 'failed',
  TEXT_UNKNOWN: 'failed',
}

export async function POST(request: NextRequest) {
  let env: SnsEnvelope
  try {
    env = JSON.parse(await request.text())
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  if (!(await verifySns(env))) return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })

  if (env.Type === 'SubscriptionConfirmation') {
    return (await confirmSnsSubscription(env)) ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: 'confirm failed' }, { status: 502 })
  }
  if (env.Type !== 'Notification') return new NextResponse(null, { status: 204 })

  const tenantId = request.nextUrl.searchParams.get('t') || ''
  const ctx = tenantId ? await lookupTenantContextById(tenantId).catch(() => null) : null
  if (tenantId && !ctx) return new NextResponse(null, { status: 204 })
  const done = () => new NextResponse(null, { status: 204 })
  const retry = () => NextResponse.json({ error: 'retry' }, { status: 503 })
  return inWebhookInbox({ provider: `sns:aws-messaging:${tenantId}`, eventId: env.MessageId, payload: env.Message }, async () => {
    try {
      await handle(env.Message, ctx, tenantId || null)
      return done()
    } catch (err) {
      console.error('[aws-messaging] event failed', err instanceof Error ? err.message : err)
      // SNS retries on 5xx; message handling is idempotent on the provider message id.
      return retry()
    }
  }, { duplicate: done, inFlight: retry })
}

const amount = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : null)

/** An SMS to another country costs the store what Amazon charged: messaging-service has the message and its wallet debit. */
async function priceSmsAbroad(event: any): Promise<void> {
  const { status } = await callService('messaging', { id: PLATFORM_TENANT_ID, slug: 'platform' }, '/messages/sms-event', {
    method: 'POST',
    internal: true,
    body: {
      message_id: event.messageId,
      status: SMS_STATUS[event.eventType],
      price: amount(event.totalMessagePrice),
      carrier_fee: amount(event.totalCarrierFee),
      reason: typeof event.messageStatusDescription === 'string' ? event.messageStatusDescription.slice(0, 500) : null,
    },
  })
  if (status >= 400) throw new Error(`messaging-service answered ${status} to an SMS event`)
}

const inCtx = <T>(ctx: TenantContext | null, fn: () => Promise<T>) => (ctx ? runWithTenantContext(ctx, fn) : fn())

/** Statuses run in the `?t=` store's context; each inbound message in the context of the store that owns the number
 *  it was sent to (tenant_messaging_senders), falling back to the hint. */
async function handle(raw: string, hintCtx: TenantContext | null, hint: string | null): Promise<void> {
  let event: any
  try {
    event = JSON.parse(raw)
  } catch {
    return
  }

  if (event?.eventType && SMS_STATUS[event.eventType] && event.messageId) {
    await inCtx(hintCtx, () => applyDeliveryStatus({ providerSid: event.messageId, status: SMS_STATUS[event.eventType], provider: 'aws', error: event.messageStatusDescription ?? null }))
    if (typeof event.isoCountryCode === 'string' && event.isoCountryCode !== 'IN') await priceSmsAbroad(event)
    return
  }
  if (!event?.whatsAppWebhookEntry) return

  for (const value of cloudWebhookValues(event.whatsAppWebhookEntry)) {
    const ours = value.metadata?.display_phone_number ? `+${value.metadata.display_phone_number.replace(/\D/g, '')}` : ''
    for (const st of value.statuses ?? []) {
      const error = st.errors?.[0] ? cloudErrorText(st.errors[0]) : null
      await inCtx(hintCtx, () => applyDeliveryStatus({ providerSid: st.id, status: st.status, provider: 'aws', error }))
    }
    if (!value.messages?.length) continue
    const target = await resolveInbound(ours, 'whatsapp', hint)
    const ctx = target.tenantId ? await lookupTenantContextById(target.tenantId).catch(() => null) : null
    if (target.tenantId && !ctx) continue
    for (const m of value.messages) {
      if (m.type === 'reaction' || m.type === 'system' || m.type === 'unsupported') continue
      const media = cloudInboundMedia(m)
      const profile = value.contacts?.find(c => c.wa_id === m.from)?.profile?.name ?? null
      const from = `+${m.from.replace(/\D/g, '')}`
      const repliedToSid = m.context?.id ?? null
      // What outreach keeps from the reply: the file (with its kind and caption), a place, a contact card.
      const carried = { media: mediaRefsFromCloud(m), location: locationFromCloud(m), contacts: contactsFromCloud(m) }
      const inbound = {
        provider: 'aws' as const,
        providerSid: m.id,
        from,
        to: ours,
        text: cloudInboundText(m),
        profileName: profile,
        media: media ? [{ ref: media.id, mime: media.mime, filename: media.filename ?? null }] : [],
      }
      await inCtx(ctx, async () => {
        // Same rules as the Twilio webhook: the admin number serves staff only, the ecom number goes to the controller's owner inbox.
        if (target.audience === 'admin') {
          await routeAdminWhatsApp({ providerSid: m.id, from, to: ours, text: inbound.text, hasMedia: !!media, repliedToSid, receivedOn: 'admin' })
          return
        }
        // The platform team's own number: the Team WhatsApp inbox, nothing else.
        if (target.audience === 'team') {
          const { handleTeamWhatsApp } = await import('@controller/lib/team-whatsapp/inbound')
          await handleTeamWhatsApp({ ...inbound, location: carried.location, contacts: carried.contacts })
          return
        }
        if (target.audience === 'ecom') {
          // An owner an outreach workflow or agent is waiting on is handled there first; the inbox still gets its copy.
          await routeOwnerOutreachReply({ from, text: inbound.text, providerMessageId: m.id, hasMedia: !!media, buttonId: m.interactive?.button_reply?.id ?? m.button?.payload ?? null, ...carried })
          await handleOwnerWhatsApp(inbound)
          return
        }
        // An owner the outreach program is talking to (flagship customer number): handled there, never by the shopper bot.
        if (!target.tenantId && (await routeOutreachWhatsApp({ from, text: inbound.text, providerMessageId: m.id, hasMedia: !!media, buttonId: m.interactive?.button_reply?.id ?? m.button?.payload ?? null, ...carried }))) return
        if (await routeAdminWhatsApp({ providerSid: m.id, from, to: ours, text: inbound.text, hasMedia: !!media, repliedToSid, receivedOn: 'customer', separateAdminNumber: target.separateAdminNumber })) return
        const r = await handleInboundWhatsApp(inbound)
        if (r) await onCustomerMessage(r.session, r.message, { repliedToSid, phone: m.from })
      })
    }
  }
}
