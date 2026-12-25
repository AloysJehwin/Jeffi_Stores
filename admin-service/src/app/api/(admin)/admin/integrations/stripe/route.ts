import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { storedStripeCreds } from '@/lib/integrations/resolve'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { stripeOffered } from '@/lib/payments/stripe/account'
import { testStripeKey } from '@/lib/payments/stripe/client'
import { keyProblem, keyUsable, stripeMode, stripeWebhookUrl, webhookSecretValid, STRIPE_KEY_PERMISSIONS, STRIPE_WEBHOOK_EVENTS } from '@/lib/payments/stripe/mode'

export const dynamic = 'force-dynamic'

// A store abroad takes cards through its own Stripe account: a restricted key and the webhook signing secret, saved in
// tenant_integration_credentials ('stripe'). Like the Razorpay keys they decide whose account the money reaches, so only
// the owner changes them, and only after Stripe accepts the key. Neither value ever goes back to the browser. With the
// platform switch off, or for an Indian store, every method answers 404.

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })
const keyHint = (key: string) => `${key.slice(0, 8)}…${key.slice(-4)}`

async function ownerGate(request: NextRequest): Promise<{ who: string | null } | NextResponse> {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'financial:write')) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  if (!hasScope(admin.role, admin.scopes, 'credentials:write')) return NextResponse.json({ error: t('api.integrations.stripe.ownerOnly') }, { status: 403 })
  return { who: admin.email ?? admin.adminId ?? null }
}

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  if (!(await stripeOffered())) return notFound()
  const tenantId = await credentialOwnerId()
  const [row, creds, tenant] = await Promise.all([
    getIntegrationCredential(tenantId, 'stripe').catch(() => null),
    storedStripeCreds(tenantId).catch(() => null),
    resolveTenant(),
  ])
  const mode = stripeMode()
  return NextResponse.json({
    mode,
    connected: !!creds,
    keyHint: creds ? keyHint(creds.restricted_key) : null,
    keyUsable: keyUsable(creds?.restricted_key, mode),
    webhookSecretSet: !!creds?.webhook_secret,
    webhookUrl: stripeWebhookUrl(await storeBaseUrlAsync(), tenant?.slug ?? ''),
    events: STRIPE_WEBHOOK_EVENTS,
    permissions: STRIPE_KEY_PERMISSIONS,
    updatedAt: (row?.meta as Record<string, unknown> | undefined)?.updated_at ?? null,
  })
}

const Body = z.object({
  restricted_key: z.string().trim().min(1).max(300),
  webhook_secret: z.string().trim().max(300).optional(),
})

/** Saves the key after Stripe accepts it. A blank signing secret keeps the saved one. */
export async function PUT(request: NextRequest) {
  const gate = await ownerGate(request)
  if (gate instanceof NextResponse) return gate
  if (!(await stripeOffered())) return notFound()
  const t = await getTranslations('admin.core')
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  const { restricted_key: key, webhook_secret } = parsed.data
  const mode = stripeMode()

  const problem = keyProblem(key, mode)
  // i18n-keys: admin.core.api.integrations.stripe.key.*
  if (problem) return NextResponse.json({ error: t(`api.integrations.stripe.key.${problem}`), code: problem }, { status: 400 })
  if (webhook_secret && !webhookSecretValid(webhook_secret)) return NextResponse.json({ error: t('api.integrations.stripe.badWebhookSecret') }, { status: 400 })

  const tenantId = await credentialOwnerId()
  const prev = await storedStripeCreds(tenantId).catch(() => null)
  const secret = webhook_secret || prev?.webhook_secret
  if (!secret) return NextResponse.json({ error: t('api.integrations.stripe.webhookSecretRequired') }, { status: 400 })

  const check = await testStripeKey(key)
  if (!check.ok) return NextResponse.json({ error: t('api.integrations.stripe.keyRefused', { reason: check.message }) }, { status: 400 })
  if (check.livemode !== (mode === 'live')) return NextResponse.json({ error: t('api.integrations.stripe.key.wrong_mode'), code: 'wrong_mode' }, { status: 400 })

  await saveIntegrationCredential({
    tenantId,
    provider: 'stripe',
    label: 'Stripe',
    configEnc: encryptToken(JSON.stringify({ restricted_key: key, webhook_secret: secret })),
    meta: { mode, key_hint: keyHint(key), webhook_secret_set: true, updated_at: new Date().toISOString(), updated_by: gate.who },
  })
  return NextResponse.json({ ok: true, keyHint: keyHint(key) })
}

/** `?action=test`: the saved key against Stripe. */
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'financial:write')) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  if (!(await stripeOffered())) return notFound()
  if (request.nextUrl.searchParams.get('action') !== 'test') return NextResponse.json({ error: t('api.common.unknownAction') }, { status: 400 })
  const creds = await storedStripeCreds(await credentialOwnerId()).catch(() => null)
  if (!creds) return NextResponse.json({ ok: false, message: t('api.integrations.stripe.notConnected') })
  if (!keyUsable(creds.restricted_key)) return NextResponse.json({ ok: false, message: t('api.integrations.stripe.key.wrong_mode') })
  const check = await testStripeKey(creds.restricted_key)
  return NextResponse.json(check.ok ? { ok: true, message: t('api.integrations.stripe.testOk') } : { ok: false, message: t('api.integrations.stripe.keyRefused', { reason: check.message }) })
}

/** Disconnects: checkout stops offering Stripe at once. Late webhooks are refused from then on. */
export async function DELETE(request: NextRequest) {
  const gate = await ownerGate(request)
  if (gate instanceof NextResponse) return gate
  if (!(await stripeOffered())) return notFound()
  await deleteIntegrationCredential(await credentialOwnerId(), 'stripe')
  return NextResponse.json({ ok: true })
}
