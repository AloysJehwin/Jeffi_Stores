import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { TeamError } from '@controller/lib/team-access/errors'
import { centralDelhivery, centralRazorpay, centralShiprocket, type CentralProvider } from '@/lib/integrations/central'
import { controlPlanePool } from '@/lib/tenant-registry'
import { lastRazorpayWebhook } from '@/lib/payments/rzp-webhook-health'
import { verifyRazorpayKeys } from '@/lib/integrations/test-connection'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'
import { getProvider } from '@/lib/shipping/providers'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import type { CentralProvidersPayload, CentralStatus, CentralUsage } from '@controller/lib/providers/central-model'

export const dynamic = 'force-dynamic'

// The central providers: the platform's Razorpay, Delhivery and Shiprocket accounts, read from env (the platform secrets). The
// controller shows their state and tests them; nothing is entered or saved here, and no secret is ever returned.

const PROVIDERS: CentralProvider[] = ['razorpay', 'delhivery', 'shiprocket']
const NAME: Record<CentralProvider, string> = { razorpay: 'Razorpay', delhivery: 'Delhivery', shiprocket: 'Shiprocket' }
const mask = (k: string) => (k.length > 12 ? `${k.slice(0, 9)}…${k.slice(-4)}` : `…${k.slice(-4)}`)
const base = () => (process.env.PUBLIC_WEBHOOK_BASE_URL || process.env.APP_URL || `https://${ROOT_DOMAIN}`).replace(/\/$/, '')

// Active stores on the platform account versus their own (the flagship is kind='flagship', not counted).
async function usage(p: CentralProvider): Promise<CentralUsage> {
  const own = p === 'razorpay' ? 'own_razorpay' : p === 'shiprocket' ? 'own_shiprocket' : 'own_delhivery'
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

async function status(p: CentralProvider): Promise<CentralStatus> {
  if (p === 'razorpay') {
    const v = await centralRazorpay()
    return {
      configured: !!v,
      hint: v ? mask(v.key_id) : null,
      mode: v ? (v.key_id.startsWith('rzp_live_') ? 'live' : 'test') : null,
      secretSet: !!v?.key_secret,
      webhookSecretSet: !!v?.webhook_secret,
      webhookUrl: `${base()}/api/webhooks/razorpay`,
      lastWebhookAt: await lastRazorpayWebhook(null).catch(() => null),
      usage: await usage(p),
    }
  }
  if (p === 'shiprocket') {
    const v = await centralShiprocket()
    return { configured: !!v, hint: v ? mask(v.email) : null, usage: await usage(p) }
  }
  const v = await centralDelhivery()
  return { configured: !!v, hint: v ? mask(v.token) : null, usage: await usage(p) }
}

const provider = (v: unknown): CentralProvider => {
  const p = PROVIDERS.find(x => x === v)
  if (!p) throw new TeamError(400, 'provider must be razorpay, delhivery or shiprocket')
  return p
}

export async function GET(req: NextRequest) {
  return controllerRoute(req, 'providers:read', async (): Promise<CentralProvidersPayload> => ({
    razorpay: await status('razorpay'),
    delhivery: await status('delhivery'),
    shiprocket: await status('shiprocket'),
  }))
}

// Test the account in env. Razorpay lists one payment; Delhivery checks a pincode; Shiprocket logs in.
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async () => {
    const p = provider((await body(req)).provider)
    const unset = { ok: false, message: `No central ${NAME[p]} account is set.` }
    if (p === 'razorpay') {
      const v = await centralRazorpay()
      return v ? verifyRazorpayKeys(v.key_id, v.key_secret) : unset
    }
    if (p === 'shiprocket') {
      const sr = await centralShiprocket()
      if (!sr) return unset
      const ok = await getProvider('shiprocket').verifyCredentials({ email: sr.email, password: sr.password })
      return {
        ok: ok === 'valid',
        message: ok === 'valid' ? 'Shiprocket accepted the API user.' : ok === 'invalid' ? 'Shiprocket rejected the API user.' : 'Could not reach Shiprocket.',
      }
    }
    const v = await centralDelhivery()
    if (!v) return unset
    const check = await verifyDelhiveryToken(v.token)
    return {
      ok: check === 'valid',
      message: check === 'valid' ? 'Delhivery accepted the token.' : check === 'invalid' ? 'Delhivery rejected the token.' : 'Could not reach Delhivery.',
    }
  })
}
