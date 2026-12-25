import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { testShip24Key } from '@/lib/shipping/aggregators/ship24'
import { deleteShip24Account, saveShip24Account, ship24Account, ship24Summary } from '@/lib/shipping/aggregators/ship24-account'

export const dynamic = 'force-dynamic'

// The store's own Ship24 account (stores outside India only): automatic tracking of parcels sent with the store's own
// carrier. Anyone who reads orders sees whether it is connected and the webhook address; only the owner saves, tests
// or removes the key. The key and the webhook secret never come back to the browser.

// On the store's own host: its pods take the updates (the platform host sends them to the flagship's).
const webhookUrl = async (slug: string) => `${(await storeBaseUrlAsync()).replace(/\/$/, '')}/api/webhooks/ship24/${slug}`

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('test') }),
  z.object({ action: z.literal('save'), api_key: z.string().trim().min(8).max(200), webhook_secret: z.string().trim().max(200).optional() }),
])

type Gate = { error: NextResponse } | { tenantId: string; slug: string; email: string | null; owner: boolean }

async function gate(request: NextRequest, write: boolean): Promise<Gate> {
  const t = await getTranslations('admin.core')
  const admin = await authenticateAdmin(request)
  if (!admin) return { error: NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 }) }
  if (!hasScope(admin.role, admin.scopes, write ? 'credentials:write' : 'orders:read')) {
    return { error: NextResponse.json({ error: write ? t('ship24.api.ownerOnly') : t('api.common.forbidden') }, { status: 403 }) }
  }
  const [region, tenant] = await Promise.all([getStoreRegion(), resolveTenant()])
  if (region.isIndia || !tenant) return { error: NextResponse.json({ error: t('ship24.api.abroadOnly') }, { status: 404 }) }
  return { tenantId: tenant.tenantId, slug: tenant.slug, email: admin.email ?? admin.adminId ?? null, owner: hasScope(admin.role, admin.scopes, 'credentials:write') }
}

export async function GET(request: NextRequest) {
  const g = await gate(request, false)
  if ('error' in g) return g.error
  return NextResponse.json({ ...(await ship24Summary(g.tenantId)), webhookUrl: await webhookUrl(g.slug), editable: g.owner })
}

export async function POST(request: NextRequest) {
  const g = await gate(request, true)
  if ('error' in g) return g.error
  const t = await getTranslations('admin.core')
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })

  if (parsed.data.action === 'test') {
    const account = await ship24Account(g.tenantId)
    if (!account) return NextResponse.json({ ok: false, reason: 'not_connected' })
    const r = await testShip24Key(account.apiKey)
    return NextResponse.json(r.ok ? { ok: true } : { ok: false, reason: r.reason })
  }

  // Saved only once Ship24 accepts the key.
  const check = await testShip24Key(parsed.data.api_key)
  if (!check.ok && (check.reason === 'unauthorized' || check.reason === 'unavailable')) {
    return NextResponse.json({ error: t(check.reason === 'unauthorized' ? 'ship24.api.keyRefused' : 'ship24.api.unreachable') }, { status: 400 })
  }
  await saveShip24Account(g.tenantId, { apiKey: parsed.data.api_key, webhookSecret: parsed.data.webhook_secret }, g.email)
  return NextResponse.json({ ok: true, ...(await ship24Summary(g.tenantId)) })
}

export async function DELETE(request: NextRequest) {
  const g = await gate(request, true)
  if ('error' in g) return g.error
  await deleteShip24Account(g.tenantId)
  return NextResponse.json({ ok: true })
}
