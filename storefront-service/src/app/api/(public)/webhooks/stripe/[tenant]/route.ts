import { NextRequest, NextResponse } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { stripeAccountFor } from '@/lib/payments/stripe/account'
import { stripeMode } from '@/lib/payments/stripe/mode'
import { verifyStripeSignature } from '@/lib/payments/stripe/signature'
import { handleStripeEvent, type StripeEvent } from '@/lib/payments/stripe/events'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'
import { startOutboxRelay } from '@/lib/reliability/relay'

/**
 * A store's own Stripe webhook. Signed with that store's signing secret over the raw body; the store is the URL slug
 * and its DB is the only one written. Each event is taken once; types we don't use answer 200.
 */
async function handle(request: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  if (stripeMode() === 'off') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { tenant: slug } = await params
  const rawBody = await request.text()
  const header = request.headers.get('stripe-signature')
  if (!header) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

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
      account = await stripeAccountFor(store.tenantId)
    } catch {
      return NextResponse.json({ error: 'retry' }, { status: 503 })
    }
    if (!account?.webhookSecret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 404 })
    if (verifyStripeSignature(rawBody, header, account.webhookSecret) !== 'ok') return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })

    let event: StripeEvent
    try {
      event = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
    }
    if (typeof event?.id !== 'string' || typeof event?.type !== 'string') return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })

    startOutboxRelay()
    const ok = (): NextResponse => NextResponse.json({ received: true })
    const retry = (): NextResponse => NextResponse.json({ error: 'retry' }, { status: 503 })
    const inbox = { provider: `stripe:${store.slug}`, eventId: event.id, eventType: event.type, payload: rawBody }
    return inWebhookInbox(inbox, async failed => {
      try {
        await handleStripeEvent(event, { store: { tenantId: store.tenantId, slug: store.slug }, account })
      } catch (err) {
        // Stripe retries a non-2xx answer for days; the inbox lets that retry in again.
        console.error('[webhook:stripe/tenant] handler failed', { slug, type: event.type, err })
        failed(err)
        return retry()
      }
      return ok()
    }, { duplicate: ok, inFlight: retry })
  })
}

export const POST = (request: NextRequest, ctx: { params: Promise<{ tenant: string }> }) =>
  runWithAuditActor('stripe', () => handle(request, ctx))
