import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { onControllerHost } from '@/lib/controller-auth/gate'
import { STOCK_KEY_PROVIDERS, stockKeyStatus, testStockKey } from '@/lib/integrations/stock-keys'

export const dynamic = 'force-dynamic'

// Providers > Stock images: the Pexels and Pixabay keys every store's stock search uses are platform secrets in the
// AI gateway. The controller says which it has and tests them; no key is accepted or returned, and every admin panel
// is refused.

const NO_STORE = { 'Cache-Control': 'no-store' }

async function platformOwner(req: NextRequest, scope: 'settings:read' | 'settings:write') {
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  const tenant = await resolveTenantId().catch(() => 'unknown' as const)
  // The controller only: a store admin, the flagship's owner included, never sees or tests these keys.
  if (tenant || !isPlatformAdmin(admin.role) || !onControllerHost(req)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403, headers: NO_STORE })
  }
  return admin
}

export async function GET(req: NextRequest) {
  const admin = await platformOwner(req, 'settings:read')
  if (admin instanceof NextResponse) return admin
  const status = await stockKeyStatus()
  return NextResponse.json(status, { status: 'error' in status ? 502 : 200, headers: NO_STORE })
}

const Body = z.object({ action: z.literal('test'), provider: z.enum(STOCK_KEY_PROVIDERS) })

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message || t('api.common.invalidRequest') }, { status: 400, headers: NO_STORE })
  }
  const admin = await platformOwner(req, 'settings:write')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json(await testStockKey(parsed.data.provider), { headers: NO_STORE })
}
