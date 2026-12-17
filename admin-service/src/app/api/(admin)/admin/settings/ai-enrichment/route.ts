import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { enrichmentQuote, getEnrichment, setEnrichment } from '@/lib/ai/enrichment'

// Settings › AI enrichment: the store's own switch. Turning it on needs the per-call price the admin was shown
// (confirmPerCallInr); a price that moved since answers 409 with the new quote. Turning it off is immediate.

const tenant = () => billingTenantId().catch(() => null)

export async function GET(req: NextRequest) {
  const admin = await requireAdminScope(req, 'credentials:read')
  if (admin instanceof NextResponse) return admin
  const tid = await tenant()
  if (!tid) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const [state, quote] = await Promise.all([getEnrichment(tid), enrichmentQuote()])
  return NextResponse.json({ ...state, quote })
}

export async function PUT(req: NextRequest) {
  const admin = await requireAdminScope(req, 'credentials:write')
  if (admin instanceof NextResponse) return admin
  const t = await getTranslations('admin.core')
  const tid = await tenant()
  if (!tid) return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body.enabled !== 'boolean') return NextResponse.json({ error: t('api.common.invalidJson') }, { status: 400 })
  const by = admin.email ?? admin.adminId ?? null
  if (!body.enabled) {
    await setEnrichment(tid, false, by, null)
    return NextResponse.json(await getEnrichment(tid))
  }
  const quote = await enrichmentQuote()
  const confirmed = Number(body.confirmPerCallInr)
  if (!Number.isFinite(confirmed) || Math.abs(confirmed - quote.perCallInr) > 0.005) {
    return NextResponse.json({ error: t('api.ai.enrichmentPriceChanged'), quote }, { status: 409 })
  }
  await setEnrichment(tid, true, by, quote.perCallInr)
  return NextResponse.json({ ...(await getEnrichment(tid)), quote })
}
