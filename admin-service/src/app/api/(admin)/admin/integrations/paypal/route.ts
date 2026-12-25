import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { storedPaypalCreds } from '@/lib/integrations/resolve'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { paypalOffered } from '@/lib/payments/paypal/account'
import { createPaypalWebhook, deletePaypalWebhook, listPaypalWebhooks, testPaypalKeys, PaypalError, type PaypalCreds } from '@/lib/payments/paypal/client'
import { paypalMode, paypalTakes, paypalWebhookUrl, PAYPAL_WEBHOOK_EVENTS } from '@/lib/payments/paypal/mode'

export const dynamic = 'force-dynamic'

// A store abroad takes payments through its own PayPal account: the REST app's client ID and secret, saved in
// tenant_integration_credentials ('paypal'). They decide whose account the money reaches, so only the owner changes
// them, and only after PayPal accepts them on the switch's own host. Saving registers the store's webhook by itself and
// keeps its ID; saving again reuses it, disconnecting removes it. The secret never goes back to the browser. With the
// platform switch off, or for an Indian store, every method answers 404.

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })
const idHint = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`
const reasonOf = (e: unknown) => (e instanceof PaypalError ? e.issue || e.message : (e as Error)?.message || '')

async function ownerGate(request: NextRequest): Promise<{ who: string | null } | NextResponse> {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'financial:write')) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  if (!hasScope(admin.role, admin.scopes, 'credentials:write')) return NextResponse.json({ error: t('api.integrations.paypal.ownerOnly') }, { status: 403 })
  return { who: admin.email ?? admin.adminId ?? null }
}

const webhookUrl = async () => paypalWebhookUrl(await storeBaseUrlAsync(), (await resolveTenant())?.slug ?? '')

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:read')
  if (admin instanceof NextResponse) return admin
  if (!(await paypalOffered())) return notFound()
  const tenantId = await credentialOwnerId()
  const [row, creds, region, url] = await Promise.all([
    getIntegrationCredential(tenantId, 'paypal').catch(() => null),
    storedPaypalCreds(tenantId).catch(() => null),
    getStoreRegion(),
    webhookUrl(),
  ])
  const mode = paypalMode()
  return NextResponse.json({
    mode,
    connected: !!creds,
    clientIdHint: creds ? idHint(creds.client_id) : null,
    keysUsable: !!creds && creds.mode === mode,
    webhookSet: !!creds?.webhook_id,
    webhookUrl: url,
    events: PAYPAL_WEBHOOK_EVENTS,
    currency: region.currency,
    currencySupported: paypalTakes(region.currency),
    updatedAt: (row?.meta as Record<string, unknown> | undefined)?.updated_at ?? null,
  })
}

const Body = z.object({
  client_id: z.string().trim().min(10).max(200),
  secret: z.string().trim().max(200).optional(),
})

/** The webhook for this address on the app the keys belong to: the one already there, else a new one. */
async function ensureWebhook(creds: PaypalCreds, url: string, savedId: string | null): Promise<string> {
  const hooks = await listPaypalWebhooks(creds)
  const mine = hooks.find(h => h.id === savedId) ?? hooks.find(h => h.url === url)
  if (mine) return mine.id
  return (await createPaypalWebhook(creds, url, PAYPAL_WEBHOOK_EVENTS)).id
}

/** Tests the keys on the switch's host, registers the webhook, then saves. A blank secret keeps the saved one. */
export async function PUT(request: NextRequest) {
  const gate = await ownerGate(request)
  if (gate instanceof NextResponse) return gate
  if (!(await paypalOffered())) return notFound()
  const t = await getTranslations('admin.core')
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  const mode = paypalMode()
  if (mode === 'off') return notFound()

  const tenantId = await credentialOwnerId()
  const prev = await storedPaypalCreds(tenantId).catch(() => null)
  const sameApp = prev?.client_id === parsed.data.client_id && prev.mode === mode
  const secret = parsed.data.secret || (sameApp ? prev!.secret : '')
  if (!secret) return NextResponse.json({ error: t('api.integrations.paypal.secretRequired') }, { status: 400 })
  const creds: PaypalCreds = { clientId: parsed.data.client_id, secret, mode }

  const check = await testPaypalKeys(creds)
  // i18n-keys: admin.core.api.integrations.paypal.*
  if (!check.ok) return NextResponse.json({ error: t('api.integrations.paypal.keysRefused', { reason: check.message }), code: 'keys' }, { status: 400 })

  const url = await webhookUrl()
  let webhookId: string
  try {
    webhookId = await ensureWebhook(creds, url, sameApp ? (prev?.webhook_id ?? null) : null)
  } catch (e) {
    return NextResponse.json({ error: t('api.integrations.paypal.webhookFailed', { reason: reasonOf(e) }), code: 'webhook' }, { status: 400 })
  }
  // Another app's webhook would keep posting here for nothing.
  if (prev?.webhook_id && !sameApp && prev.mode === mode) {
    await deletePaypalWebhook({ clientId: prev.client_id, secret: prev.secret, mode }, prev.webhook_id).catch(() => {})
  }

  await saveIntegrationCredential({
    tenantId,
    provider: 'paypal',
    label: 'PayPal',
    configEnc: encryptToken(JSON.stringify({ client_id: creds.clientId, secret, webhook_id: webhookId, mode })),
    meta: { mode, client_hint: idHint(creds.clientId), webhook_id: webhookId, updated_at: new Date().toISOString(), updated_by: gate.who },
  })
  return NextResponse.json({ ok: true, clientIdHint: idHint(creds.clientId) })
}

/** `?action=test`: the saved keys against PayPal. */
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'financial:write')) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  if (!(await paypalOffered())) return notFound()
  if (request.nextUrl.searchParams.get('action') !== 'test') return NextResponse.json({ error: t('api.common.unknownAction') }, { status: 400 })
  const mode = paypalMode()
  const c = await storedPaypalCreds(await credentialOwnerId()).catch(() => null)
  if (!c) return NextResponse.json({ ok: false, message: t('api.integrations.paypal.notConnected') })
  if (mode === 'off' || c.mode !== mode) return NextResponse.json({ ok: false, message: t('api.integrations.paypal.wrongMode') })
  const check = await testPaypalKeys({ clientId: c.client_id, secret: c.secret, mode })
  return NextResponse.json(check.ok ? { ok: true, message: t('api.integrations.paypal.testOk') } : { ok: false, message: t('api.integrations.paypal.keysRefused', { reason: check.message }) })
}

/** Disconnects: its webhook is removed from PayPal and checkout stops offering PayPal at once. */
export async function DELETE(request: NextRequest) {
  const gate = await ownerGate(request)
  if (gate instanceof NextResponse) return gate
  if (!(await paypalOffered())) return notFound()
  const tenantId = await credentialOwnerId()
  const c = await storedPaypalCreds(tenantId).catch(() => null)
  if (c?.webhook_id && (c.mode === 'sandbox' || c.mode === 'live')) {
    await deletePaypalWebhook({ clientId: c.client_id, secret: c.secret, mode: c.mode }, c.webhook_id).catch(() => {})
  }
  await deleteIntegrationCredential(tenantId, 'paypal')
  return NextResponse.json({ ok: true })
}
