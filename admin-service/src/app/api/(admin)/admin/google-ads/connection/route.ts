import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import {
  adsTenantKey,
  readAdsConfig,
  saveAdsConfig,
  deleteAdsConfig,
  managerClient,
  ownAdsAuth,
  type GoogleAdsConfig,
} from '@/lib/google-ads/credentials'
import { GoogleAdsClient, GoogleAdsApiError, isValidCustomerId, normalizeCustomerId, formatCustomerId } from '@/lib/google-ads/client'
import { verifyAccount } from '@/lib/google-ads/accounts'
import { getAdsConnectionStatus } from '@/lib/google-ads/connection'
import { isAdsSyncRunning } from '@/lib/google-ads/sync'
import { adminApi, adminZod } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const customerId = z.string().trim().refine(isValidCustomerId, 'Enter the 10-digit customer id (123-456-7890)')
const optionalId = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine(v => !v || isValidCustomerId(v), 'Manager id must be a 10-digit customer id')
const blank = (v: unknown) => (typeof v === 'string' && !v.trim() ? undefined : v)
const developerToken = z.preprocess(
  blank,
  z.string().trim().regex(/^[A-Za-z0-9_-]{10,64}$/, 'That does not look like a Google Ads developer token').optional()
)
const clientId = z.preprocess(
  blank,
  z.string().trim().regex(/\.apps\.googleusercontent\.com$/, 'OAuth client ID ends with .apps.googleusercontent.com').optional()
)
const clientSecret = z.preprocess(blank, z.string().trim().min(10, 'adsClientSecret').optional())

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('select'), customerId, loginCustomerId: optionalId }),
  z
    .object({
      action: z.literal('manual'),
      customerId,
      loginCustomerId: optionalId,
      refreshToken: z.string().trim().min(20, 'adsRefreshToken'),
      // The store's own API access; each one left out uses the platform's.
      developerToken,
      clientId,
      clientSecret,
    })
    .refine(b => !b.clientId === !b.clientSecret, 'Enter both the OAuth client ID and secret, or neither'),
  z.object({ action: z.literal('manager'), customerId, invite: z.boolean().optional() }),
])

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'google_ads:read')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json(await getAdsConnectionStatus(await adsTenantKey()))
}

const message = (e: unknown) => (e instanceof GoogleAdsApiError || e instanceof Error ? e.message : String(e))

// Connect an account: pick one after Google sign-in, enter credentials by hand, or have the
// manager account manage it. Every path proves access with one read before saving.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'google_ads:write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: await adminZod(parsed.error) }, { status: 400 })
  }
  const body = parsed.data
  const tenantKey = await adsTenantKey()
  const cid = normalizeCustomerId(body.customerId)

  let cfg: GoogleAdsConfig
  let client: GoogleAdsClient
  try {
    if (body.action === 'manager') {
      // The platform manager account can reach stores' accounts: not for a review session.
      if (admin.review) return NextResponse.json({ error: 'Not available in a review session' }, { status: 403 })
      const mgr = managerClient({ retryDelays: [] })
      if (!mgr) {
        return NextResponse.json(
          { error: await adminApi('thePlatformManagerAccountIsNotConfigured') },
          { status: 503 }
        )
      }
      cfg = { customer_id: cid, connected_via: 'manager' }
      client = mgr.forCustomer(cid, mgr.customerId)
      try {
        const info = await verifyAccount(client)
        await saveAdsConfig(tenantKey, cfg, { account_name: info.descriptive_name, link_status: 'active' })
      } catch (e) {
        if (!body.invite) throw e
        // Not linked yet: send a manager link invitation the owner accepts in Google Ads.
        await mgr.post('/customerClientLinks:mutate', {
          operation: { create: { clientCustomer: `customers/${cid}`, status: 'PENDING' } },
        })
        await saveAdsConfig(tenantKey, cfg, { link_status: 'invited' })
        await audit(request, admin.adminId, `Invited Google Ads ${formatCustomerId(cid)} to the platform manager account`)
        return NextResponse.json({
          ok: true,
          invited: true,
          message: `Invitation sent. In Google Ads for ${formatCustomerId(cid)}, open Admin > Access and security > Managers and accept it.`,
        })
      }
    } else {
      const existing = body.action === 'select' ? await readAdsConfig(tenantKey) : null
      const refreshToken = body.action === 'manual' ? body.refreshToken : existing?.oauth_refresh_token
      if (!refreshToken) return NextResponse.json({ error: await adminApi('signInWithGoogleFirst') }, { status: 400 })
      // A pending sign-in carries any own developer token it kept; manual entry brings its own.
      const own =
        body.action === 'manual'
          ? { developer_token: body.developerToken, client_id: body.clientId, client_secret: body.clientSecret }
          : { developer_token: existing?.developer_token, client_id: existing?.client_id, client_secret: existing?.client_secret }
      if (!own.developer_token && !process.env.GOOGLE_ADS_DEVELOPER_TOKEN) {
        return NextResponse.json({ error: 'Enter your Google Ads developer token (this platform has none).' }, { status: 400 })
      }
      cfg = {
        oauth_refresh_token: refreshToken,
        customer_id: cid,
        login_customer_id: body.loginCustomerId ? normalizeCustomerId(body.loginCustomerId) : undefined,
        connected_via: body.action === 'manual' ? 'manual' : 'oauth',
        // The sign-in's granted scopes stay with its token (conversion uploads check them).
        ...(body.action === 'select' && existing?.scopes ? { scopes: existing.scopes } : {}),
        ...(own.developer_token ? { developer_token: own.developer_token } : {}),
        ...(own.client_id && own.client_secret ? { client_id: own.client_id, client_secret: own.client_secret } : {}),
      }
      client = new GoogleAdsClient({
        refreshToken,
        customerId: cid,
        loginCustomerId: cfg.login_customer_id,
        retryDelays: [],
        ...ownAdsAuth(cfg),
      })
      const info = await verifyAccount(client)
      await saveAdsConfig(tenantKey, cfg, { account_name: info.descriptive_name })
    }
  } catch (e) {
    return NextResponse.json({ error: message(e) }, { status: 400 })
  }

  await audit(request, admin.adminId, `Connected Google Ads account ${formatCustomerId(cid)} (${cfg.connected_via})`)
  return NextResponse.json({ ok: true, status: await getAdsConnectionStatus(tenantKey) })
}

// The synced report data stays (it is the store's own history); only the credential goes.
export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, 'google_ads:write')
  if (admin instanceof NextResponse) return admin
  if (await isAdsSyncRunning()) {
    return NextResponse.json({ error: 'A Google Ads sync is running. Disconnect once it finishes.' }, { status: 409 })
  }
  await deleteAdsConfig(await adsTenantKey())
  await audit(request, admin.adminId, 'Disconnected Google Ads')
  return NextResponse.json({ ok: true })
}

function audit(request: NextRequest, adminId: string | null, summary: string) {
  return logAdminAudit({ adminId, action: 'update', entityType: 'system', entityId: null, summary, request })
}
