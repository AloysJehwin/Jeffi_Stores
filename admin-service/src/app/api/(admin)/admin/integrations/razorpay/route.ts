import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { storedRazorpayKeys } from '@/lib/integrations/resolve'
import { centralRazorpay } from '@/lib/integrations/central'
import { testRazorpay, verifyRazorpayKeys } from '@/lib/integrations/test-connection'
import { onControllerHost } from '@/lib/controller-auth/gate'
import { razorpayAccountFor, type RazorpayAccountInfo } from '@/lib/payments/rzp-account'
import { lastRazorpayWebhook } from '@/lib/payments/rzp-webhook-health'
import { RAZORPAY_WEBHOOK_EVENTS } from '@/lib/payments/razorpay-events/dispatch'

export const dynamic = 'force-dynamic'

// The store's Razorpay account. Its keys decide whose bank customers' money reaches, so only the store
// owner changes them, only on a store set up to collect on its own account, and only after Razorpay
// accepts them. Jeffi Stores collects on the central account, managed in the controller; an admin panel is told only
// that it does, and whether it is live or test.

const mask = (k: string) => (k.length > 12 ? `${k.slice(0, 9)}…${k.slice(-4)}` : k)
const base = () => (process.env.PUBLIC_WEBHOOK_BASE_URL || process.env.APP_URL || `https://${ROOT_DOMAIN}`).replace(/\/$/, '')


export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  const account = await razorpayAccountFor()
  const own = account.ownFlag
  // A store marked own shows the keys it saved (even before they take effect).
  const creds =
    account.kind === 'central'
      ? await centralRazorpay().catch(() => null)
      : own && account.tenantId
        ? await storedRazorpayKeys(account.tenantId).catch(() => null)
        : null
  const keyId = creds?.key_id || null
  // The central account's key id and webhook secret state are the controller's.
  const withheld = account.kind === 'central' && !onControllerHost(request)
  const info: RazorpayAccountInfo = {
    kind: account.kind,
    ownFlag: own,
    editable: own && hasScope(admin.role, admin.scopes, 'credentials:write') && hasScope(admin.role, admin.scopes, 'financial:write'),
    keyId: keyId && !withheld ? mask(keyId) : null,
    mode: keyId ? (keyId.startsWith('rzp_live_') ? 'live' : 'test') : null,
    webhookSecretSet: !withheld && !!creds?.webhook_secret,
    // The central account's webhook is set up in the controller, not shown to a store.
    webhookUrl: own && account.slug ? `${base()}/api/webhooks/razorpay/${account.slug}` : null,
    events: account.kind === 'central' ? [] : RAZORPAY_WEBHOOK_EVENTS.filter(e => !e.platformOnly).map(e => e.event),
    lastWebhookAt: account.kind === 'route' && !own ? null : await lastRazorpayWebhook(account.tenantId),
  }
  return NextResponse.json(info)
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('test') }),
  z.object({
    action: z.literal('save'),
    key_id: z.string().trim().min(1),
    key_secret: z.string().trim().min(1),
    webhook_secret: z.string().trim().optional(),
  }),
])

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'financial:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message || t('api.common.invalidRequest') }, { status: 400 })
  }
  const account = await razorpayAccountFor()

  if (parsed.data.action === 'test') return NextResponse.json(await testRazorpay(account.tenantId ?? undefined))

  if (!account.tenantId || !account.ownFlag) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.integrations.razorpayCentralKeys') }, { status: 403 })
  }
  if (!hasScope(admin.role, admin.scopes, 'credentials:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.integrations.razorpayOwnerOnly') }, { status: 403 })
  }

  const { key_id, key_secret } = parsed.data
  const check = await verifyRazorpayKeys(key_id, key_secret)
  if (!check.ok) return NextResponse.json({ error: check.message }, { status: 400 })

  const existing = await getIntegrationCredential(account.tenantId, 'razorpay').catch(() => null)
  const prev = existing ? await storedRazorpayKeys(account.tenantId).catch(() => null) : null
  const webhookSecret = parsed.data.webhook_secret || prev?.webhook_secret
  await saveIntegrationCredential({
    tenantId: account.tenantId,
    provider: 'razorpay',
    label: 'Razorpay',
    configEnc: encryptToken(JSON.stringify({ key_id, key_secret, webhook_secret: webhookSecret })),
    meta: { ...(existing?.meta ?? {}), key_id, updated_at: new Date().toISOString(), updated_by: admin.email ?? admin.adminId ?? null },
  })
  return NextResponse.json({ ok: true, message: check.message, webhookSecretSet: !!webhookSecret })
}
