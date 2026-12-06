import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { queryOne } from '@/lib/shared/db'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { loadCustomerSubscriptions } from '@/lib/subscriptions/customer'
import {
  SubscriptionError,
  cancelSubscription,
  changeSubscriptionAddress,
  pauseSubscription,
  resumeSubscription,
} from '@/lib/subscriptions/service'
import { withApiErrors } from '@storefront/lib/api-messages'

const ActionSchema = z.object({
  action: z.enum(['cancel', 'pause', 'resume', 'address']),
  addressId: zUuid.nullish(),
})

// The subscription library answers in English (admin reads it too), so the route words it for the customer.
// A message not listed here goes out as it is.
async function subscriptionErrorText(message: string): Promise<string> {
  const t = await getTranslations('account')

  const minimum = message.match(/^This subscription has a minimum of (\d+) charges; .*\((\d+) paid so far\)\.$/)
  if (minimum) return t('errors.user.subscription.minimum', { min: minimum[1], paid: minimum[2] })

  const fixed: Record<string, () => string> = {
    'Subscription not found': () => t('errors.user.subscription.notFound'),
    'This subscription cannot be managed here': () => t('errors.user.subscription.notManaged'),
    'Store payment account is not connected': () => t('errors.user.subscription.notConnected'),
    'Subscription is already ended': () => t('errors.user.subscription.ended'),
    'Only an active subscription can be paused': () => t('errors.user.subscription.pauseActiveOnly'),
    'Only a paused subscription can be resumed': () => t('errors.user.subscription.resumePausedOnly'),
    'Digital subscriptions have no delivery address': () => t('errors.user.subscription.noDigitalAddress'),
    'Address not found': () => t('errors.user.addressNotFound'),
    'Subscriptions are available in India only': () => t('errors.user.subscription.indiaOnly'),
    'UPI Autopay is not available for this store right now': () => t('errors.user.subscription.autopayUnavailable'),
    'The UPI mandate is paused in your UPI app. Resume it there first.': () => t('errors.user.subscription.mandatePaused'),
    'The UPI mandate is no longer active. Please start a new subscription.': () => t('errors.user.subscription.mandateInactive'),
  }
  return fixed[message]?.() ?? message
}

async function post(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const user = await authenticateAnyUser(request)
    if (!user) return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    const { id } = await params
    if (!zUuid.safeParse(id).success) return NextResponse.json({ error: t('errors.user.subscription.notFound') }, { status: 404 })

    const parsed = parseBody(ActionSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { action, addressId } = parsed.data

    const owned = await queryOne<{ id: string }>(
      `SELECT id FROM subscriptions WHERE id = $1 AND user_id = $2 AND COALESCE(source, 'legacy') <> 'legacy'`,
      [id, user.userId]
    )
    if (!owned) return NextResponse.json({ error: t('errors.user.subscription.notFound') }, { status: 404 })

    if (action === 'cancel') await cancelSubscription(id, { atCycleEnd: true, actor: 'customer' })
    else if (action === 'pause') await pauseSubscription(id, 'customer')
    else if (action === 'resume') await resumeSubscription(id)
    else {
      if (!addressId) return NextResponse.json({ error: 'addressId is required' }, { status: 400 })
      await changeSubscriptionAddress(id, user.userId, addressId)
    }

    const [subscription] = await loadCustomerSubscriptions(user.userId, id)
    return NextResponse.json({ subscription })
  } catch (err) {
    if (err instanceof SubscriptionError) return NextResponse.json({ error: await subscriptionErrorText(err.message) }, { status: err.status })
    console.error('[user/subscriptions/:id]', err)
    return NextResponse.json({ error: t('errors.user.subscription.updateFailed') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
