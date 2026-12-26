import { NextRequest, NextResponse } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { paypalAccountFor } from '@/lib/payments/paypal/account'
import { paypalAllowedFor, paypalMode } from '@/lib/payments/paypal/mode'
import { signatureHeaders, verifyPaypalWebhook } from '@/lib/payments/paypal/client'
import { handlePaypalEvent, type PaypalEvent } from '@/lib/payments/paypal/events'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'
import { startOutboxRelay } from '@/lib/reliability/relay'

/**
 * A store's own PayPal webhook. Genuine only when PayPal's verify-webhook-signature says so for this store's webhook ID,
 * over the raw body exactly as received; the store is the URL slug and its DB is the only one written. Each event is
 * taken once; types we don't use answer 200; a failure answers 503 so PayPal sends it again.
 */
async function handle(request: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  if (paypalMode() === 'off') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { tenant: slug } = await params
  const rawBody = await request.text()
  const sig = signatureHeaders(request.headers)
  if (!sig) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })
  // Read before PayPal is asked: the body goes into that question as it is, so it has to be one JSON value.
  let event: PaypalEvent
  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }
  if (typeof event?.id !== 'string' || typeof event?.event_type !== 'string') return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })

  let ctx
  try {
    ctx = await lookupTenantContextBySlug(slug)
  } catch {
    return NextResponse.json({ error: 'retry' }, { status: 503 })
  }
  if (!ctx) return NextResponse.json({ error: 'Unknown store' }, { status: 404 })
  const store = ctx

  return runWithTenantContext(store, async () => {
    let account
    try {
      if (!paypalAllowedFor(await getStoreRegion())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      account = await paypalAccountFor(store.tenantId)
    } catch {
      return NextResponse.json({ error: 'retry' }, { status: 503 })
    }
    if (!account?.webhookId) return NextResponse.json({ error: 'Webhook not configured' }, { status: 404 })
    let genuine: boolean
    try {
      genuine = await verifyPaypalWebhook(account.creds, rawBody, sig, account.webhookId)
    } catch {
      // PayPal could not be asked: not proven either way, so it may send it again.
      return NextResponse.json({ error: 'retry' }, { status: 503 })
    }
    if (!genuine) return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })

    startOutboxRelay()
    const ok = (): NextResponse => NextResponse.json({ received: true })
    const retry = (): NextResponse => NextResponse.json({ error: 'retry' }, { status: 503 })
    const inbox = { provider: `paypal:${store.slug}`, eventId: event.id, eventType: event.event_type, payload: rawBody }
    return inWebhookInbox(inbox, async failed => {
      try {
        await handlePaypalEvent(event, { store: { tenantId: store.tenantId, slug: store.slug }, account })
      } catch (err) {
        console.error('[webhook:paypal/tenant] handler failed', { slug, type: event.event_type, err })
        failed(err)
        return retry()
      }
      return ok()
    }, { duplicate: ok, inFlight: retry })
  })
}

export const POST = (request: NextRequest, ctx: { params: Promise<{ tenant: string }> }) =>
  runWithAuditActor('paypal', () => handle(request, ctx))
