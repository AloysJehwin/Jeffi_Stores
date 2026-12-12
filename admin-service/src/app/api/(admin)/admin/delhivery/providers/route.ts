import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryMany } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import {
  DEFAULT_PROVIDER_KEY,
  PROVIDER_IDS,
  SHIPROCKET_COURIER_RULE_KEY as COURIER_RULE_KEY,
  SHIPROCKET_WEBHOOK_TOKEN_KEY,
  getProvider,
  invalidateDefaultProvider,
  providerStates,
} from '@/lib/shipping/providers'
import { parseCourierRule } from '@/lib/shipping/providers/shiprocket'

export const dynamic = 'force-dynamic'

async function settings(): Promise<Record<string, string>> {
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
    [[DEFAULT_PROVIDER_KEY, COURIER_RULE_KEY, SHIPROCKET_WEBHOOK_TOKEN_KEY]]
  ).catch(() => [])
  return Object.fromEntries((rows || []).map(r => [r.key, r.value]))
}

async function snapshot(request: NextRequest) {
  const [states, s] = await Promise.all([providerStates(await billingTenantId()), settings()])
  const providers = PROVIDER_IDS.map(id => {
    const p = getProvider(id)
    return { id, label: p.label, state: states[id], capabilities: p.capabilities }
  })
  const stored = s[DEFAULT_PROVIDER_KEY]
  const host = request.headers.get('host') || new URL(request.url).host
  return {
    providers,
    defaultProvider: PROVIDER_IDS.includes(stored as any) ? stored : 'delhivery',
    courierRule: parseCourierRule(s[COURIER_RULE_KEY]),
    webhook: {
      url: `https://${host}/api/webhooks/shiprocket`,
      tokenSource: s[SHIPROCKET_WEBHOOK_TOKEN_KEY] ? 'store' : process.env.SHIPROCKET_WEBHOOK_TOKEN ? 'platform' : null,
    },
  }
}

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return NextResponse.json(await snapshot(request))
}

const PatchSchema = z.object({
  defaultProvider: z.enum(['delhivery', 'shiprocket']).optional(),
  courierRule: z.string().regex(/^(recommended|cheapest|fastest|pinned:\d+)$/).optional(),
  // 'generate' mints a token, shown once in the response; otherwise the token to store.
  webhookToken: z.string().min(16).max(128).optional(),
  generateWebhookToken: z.boolean().optional(),
})

const save = (key: string, value: string) =>
  query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  )

export async function PATCH(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const parsed = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400 })
  const { defaultProvider, courierRule, webhookToken, generateWebhookToken } = parsed.data

  if (defaultProvider) {
    const states = await providerStates(await billingTenantId())
    if (states[defaultProvider] === 'not_connected')
      return NextResponse.json({ error: `${getProvider(defaultProvider).label} is not connected for this store.` }, { status: 422 })
    await save(DEFAULT_PROVIDER_KEY, defaultProvider)
    invalidateDefaultProvider()
  }
  if (courierRule) await save(COURIER_RULE_KEY, courierRule)

  let generated: string | undefined
  if (generateWebhookToken) generated = randomBytes(24).toString('hex')
  const token = generated ?? webhookToken
  if (token) await save(SHIPROCKET_WEBHOOK_TOKEN_KEY, token)

  return NextResponse.json({ ...(await snapshot(request)), ...(generated ? { generatedWebhookToken: generated } : {}) })
}
