import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { TeamError } from '@controller/lib/team-access/errors'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { centralAccount, clearCentralAccount, saveCentralAccount, type CentralProvider } from '@/lib/integrations/central'
import { getIntegrationCredential } from '@/lib/tenant-registry/integrations'
import { controlPlanePool } from '@/lib/tenant-registry'
import { lastRazorpayWebhook } from '@/lib/payments/rzp-webhook-health'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { verifyRazorpayKeys } from '@/lib/integrations/test-connection'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import type { CentralProvidersPayload, CentralStatus, CentralUsage } from '@controller/lib/providers/central-model'

export const dynamic = 'force-dynamic'

// The central providers: the platform's Razorpay and Delhivery accounts. Jeffi Stores collects and ships on them, and
// stores without their own account use them. Saved encrypted in the controller; env is the fallback until one is saved.
// Nothing here ever returns a secret: only the source, masked hints and whether each part is set.

const PROVIDERS: CentralProvider[] = ['razorpay', 'delhivery']
const NAME: Record<CentralProvider, string> = { razorpay: 'Razorpay', delhivery: 'Delhivery' }
const mask = (k: string) => (k.length > 12 ? `${k.slice(0, 9)}…${k.slice(-4)}` : `…${k.slice(-4)}`)
const base = () => (process.env.PUBLIC_WEBHOOK_BASE_URL || process.env.APP_URL || `https://${ROOT_DOMAIN}`).replace(/\/$/, '')

// Active stores on the platform account versus their own (the flagship is kind='flagship', not counted).
async function usage(p: CentralProvider): Promise<CentralUsage> {
  const own = p === 'razorpay' ? 'own_razorpay' : 'own_delhivery'
  const route = p === 'razorpay' ? ' AND razorpay_linked_account_id IS NOT NULL' : ''
  const r = await controlPlanePool()
    .query(
      `SELECT COUNT(*) FILTER (WHERE ${own} = false${route})::int AS platform, COUNT(*) FILTER (WHERE ${own} = true)::int AS own
         FROM tenants WHERE kind = 'store' AND status = 'active'`
    )
    .catch(() => null)
  const n = r?.rows[0]?.platform ?? 0
  return { ...(p === 'razorpay' ? { storesOnRoute: n } : { storesOnPlatform: n }), storesOwn: r?.rows[0]?.own ?? 0 }
}

async function saved(p: CentralProvider, source: string) {
  if (source !== 'saved') return { savedAt: null, savedBy: null }
  const row = (await getIntegrationCredential(FLAGSHIP_TENANT_ID, `central_${p}`).catch(() => null)) as { meta?: Record<string, any>; updated_at?: string | Date } | null
  const at = row?.meta?.updated_at ?? row?.updated_at
  return { savedAt: at ? new Date(at).toISOString() : null, savedBy: (row?.meta?.updated_by as string) ?? null }
}

async function status(p: CentralProvider): Promise<CentralStatus> {
  const { value, source } = await centralAccount(p)
  const extra = { ...(await saved(p, source)), usage: await usage(p) }
  if (p === 'razorpay') {
    const v = value as { key_id: string; key_secret: string; webhook_secret?: string } | null
    return {
      source,
      hint: v ? mask(v.key_id) : null,
      mode: v ? (v.key_id.startsWith('rzp_live_') ? 'live' : 'test') : null,
      secretSet: !!v?.key_secret,
      webhookSecretSet: !!v?.webhook_secret,
      webhookUrl: `${base()}/api/webhooks/razorpay`,
      lastWebhookAt: await lastRazorpayWebhook(null).catch(() => null),
      ...extra,
    }
  }
  const v = value as { token: string } | null
  return { source, hint: v ? mask(v.token) : null, ...extra }
}

const provider = (v: unknown): CentralProvider => {
  const p = PROVIDERS.find(x => x === v)
  if (!p) throw new TeamError(400, 'provider must be razorpay or delhivery')
  return p
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function audit(s: ControllerSession, req: NextRequest, action: string, p: CentralProvider, summary: string, metadata: Record<string, unknown> = {}) {
  return controllerAudit({ actorId: s.userId, actorEmail: s.email, action, entityType: 'central_provider', entityId: p, summary, metadata: { provider: p, ...metadata }, request: req })
}

export async function GET(req: NextRequest) {
  return controllerRoute(req, 'providers:read', async (): Promise<CentralProvidersPayload> => ({ razorpay: await status('razorpay'), delhivery: await status('delhivery') }))
}

// Save: Razorpay { key_id, key_secret, webhook_secret? } (a blank webhook secret keeps the saved one), Delhivery { token }.
// The credentials are checked with the provider first, so a typo never replaces a working account.
export async function PUT(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async s => {
    const b = await body(req)
    const p = provider(b.provider)
    if (p === 'razorpay') {
      const key_id = str(b.key_id)
      const key_secret = str(b.key_secret)
      if (!key_id || !key_secret) throw new TeamError(400, 'The key id and key secret are both required.')
      const check = await verifyRazorpayKeys(key_id, key_secret)
      if (!check.ok) throw new TeamError(400, check.message)
      const prev = await centralAccount('razorpay')
      const webhook_secret = str(b.webhook_secret) || (prev.source === 'saved' ? prev.value?.webhook_secret : undefined)
      await saveCentralAccount('razorpay', { key_id, key_secret, ...(webhook_secret ? { webhook_secret } : {}) }, { key_id, updated_by: s.email, updated_at: new Date().toISOString() })
      await audit(s, req, 'central_provider_saved', p, `Saved the central Razorpay account (${mask(key_id)})`, { key_id: mask(key_id), webhook_secret_set: !!webhook_secret })
      return { ok: true, message: check.message, status: await status(p) }
    }
    const token = str(b.token)
    if (!token) throw new TeamError(400, 'The API token is required.')
    const check = await verifyDelhiveryToken(token)
    if (check === 'invalid') throw new TeamError(400, 'Delhivery rejected this token.')
    await saveCentralAccount('delhivery', { token }, { updated_by: s.email, updated_at: new Date().toISOString() })
    await audit(s, req, 'central_provider_saved', p, 'Saved the central Delhivery account', { token: mask(token), verified: check === 'valid' })
    return { ok: true, message: check === 'valid' ? 'Delhivery accepted the token.' : 'Saved. Delhivery could not be reached to check the token.', status: await status(p) }
  })
}

// Clear the saved account: back to the env fallback (or nothing when env has none). ?provider=razorpay|delhivery
export async function DELETE(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async s => {
    const p = provider(req.nextUrl.searchParams.get('provider'))
    await clearCentralAccount(p)
    await audit(s, req, 'central_provider_cleared', p, `Cleared the saved central ${NAME[p]} account`)
    return { ok: true, status: await status(p) }
  })
}

// Test the account in force (saved, else env). Razorpay lists one payment; Delhivery checks a pincode.
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async () => {
    const p = provider((await body(req)).provider)
    const { value } = await centralAccount(p)
    if (!value) return { ok: false, message: `No central ${NAME[p]} account is set.` }
    if (p === 'razorpay') {
      const v = value as { key_id: string; key_secret: string }
      return verifyRazorpayKeys(v.key_id, v.key_secret)
    }
    const check = await verifyDelhiveryToken((value as { token: string }).token)
    return {
      ok: check === 'valid',
      message: check === 'valid' ? 'Delhivery accepted the token.' : check === 'invalid' ? 'Delhivery rejected the token.' : 'Could not reach Delhivery.',
    }
  })
}
