import { NextRequest, NextResponse } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { dispatchRazorpayEvent, TransientWebhookError, verifyRazorpaySignature } from '@/lib/payments/razorpay-events/dispatch'
import { noteRazorpayWebhook } from '@/lib/payments/rzp-webhook-health'
import { onBillingSubscription } from '@controller/lib/billing/webhook'
import { centralRazorpay } from '@/lib/integrations/central'
import { bodyEventId } from '@/lib/reliability/inbox'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'
import { startOutboxRelay } from '@/lib/reliability/relay'

/**
 * The central Razorpay account's webhook (secret saved in the controller, env fallback). It hits one fixed URL with no store host, so each handler
 * finds the store from the event and writes inside it. Own-key stores use /webhooks/razorpay/[tenant].
 * Workspace billing subscriptions (plan, add-ons, sites) go to lib/billing/webhook.ts; a store's site design paid for
 * in Your site to lib/site-studio/design-payment.ts (the fallback when the browser never confirmed it).
 */
async function handle(request: NextRequest) {
  const rawBody = await request.text()
  const signature = request.headers.get('x-razorpay-signature')
  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

  const secret = (await centralRazorpay())?.webhook_secret
  if (!secret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 })
  if (!verifyRazorpaySignature(rawBody, signature, secret)) return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  noteRazorpayWebhook(null)
  startOutboxRelay()

  const eventId = request.headers.get('x-razorpay-event-id')
  const ok = (): NextResponse => NextResponse.json({ status: 'ok' })
  const retry = (): NextResponse => NextResponse.json({ error: 'retry' }, { status: 503 })
  return inWebhookInbox({ provider: 'razorpay', eventId: eventId || bodyEventId(rawBody), payload: rawBody }, async failed => {
    try {
      const event = JSON.parse(rawBody)
      const payment = event?.event === 'payment.captured' ? event?.payload?.payment?.entity : null
      // A site design is known by its order in the studio's record, never by the payment's notes. Every captured payment
      // of the account passes here, a store's too, so a fault is worth a resend: settling twice changes nothing.
      if (payment?.order_id) {
        const { onDesignPaymentCaptured } = await import('@controller/lib/site-studio/design-payment')
        const ours = await onDesignPaymentCaptured(payment).catch(e => {
          throw new TransientWebhookError('site design lookup failed', e)
        })
        if (ours) return ok()
      }
      await dispatchRazorpayEvent(event, {
        source: 'platform',
        store: null,
        eventId,
        accountId: event?.account_id ?? null,
        onBillingSubscription,
      })
    } catch (err) {
      // Razorpay disables a webhook that keeps failing, so only a retryable failure gets a 5xx.
      if (err instanceof TransientWebhookError) return retry()
      console.error('[webhook:razorpay] handler failed', err)
      failed(err)
    }
    return ok()
  }, { duplicate: ok, inFlight: retry })
}

export const POST = (request: NextRequest) => runWithAuditActor('razorpay', () => handle(request))
