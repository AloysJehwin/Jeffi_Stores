import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { onControllerHost } from '@/lib/controller-auth/gate'
import { STOCK_KEY_PROVIDERS, getStockKeys, removeStockKey, saveStockKey, stockKeyStatus, testStockKey } from '@/lib/integrations/stock-keys'

export const dynamic = 'force-dynamic'

// Providers > Stock images: the Pexels and Pixabay keys every store's stock search uses. A service integration, so
// it is entered in the controller (stored encrypted), never in env or the secret stores; the flagship admin only
// reads it. Values are accepted but never returned: GET says only which keys are set.

const NO_STORE = { 'Cache-Control': 'no-store' }

async function platformOwner(req: NextRequest, scope: 'settings:read' | 'settings:write') {
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  const tenant = await resolveTenantId().catch(() => 'unknown' as const)
  // The controller only: a store admin, the flagship's owner included, never reads or tests these keys.
  if (tenant || !isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403, headers: NO_STORE })
  return admin
}

export async function GET(req: NextRequest) {
  const admin = await platformOwner(req, 'settings:read')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ keys: await stockKeyStatus() }, { headers: NO_STORE })
}

const Provider = z.enum(STOCK_KEY_PROVIDERS)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), provider: Provider, key: z.string().trim().min(8).max(200) }),
  z.object({ action: z.literal('test'), provider: Provider }),
  z.object({ action: z.literal('remove'), provider: Provider }),
])

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400, headers: NO_STORE })
  const b = parsed.data
  const admin = await platformOwner(req, b.action === 'test' ? 'settings:read' : 'settings:write')
  if (admin instanceof NextResponse) return admin
  if (b.action !== 'test' && !onControllerHost(req)) {
    return NextResponse.json({ error: 'Stock image keys are changed in the controller.' }, { status: 403, headers: NO_STORE })
  }
  const by = admin.email ?? admin.adminId ?? null

  if (b.action === 'test') {
    const key = (await getStockKeys())[b.provider]
    if (!key) return NextResponse.json({ ok: false, message: 'No key is set.' }, { headers: NO_STORE })
    return NextResponse.json(await testStockKey(b.provider, key), { headers: NO_STORE })
  }
  if (b.action === 'remove') {
    await removeStockKey(b.provider, by)
    return NextResponse.json({ ok: true, keys: await stockKeyStatus() }, { headers: NO_STORE })
  }
  const check = await testStockKey(b.provider, b.key)
  if (!check.ok) return NextResponse.json({ error: check.message }, { status: 400, headers: NO_STORE })
  await saveStockKey(b.provider, b.key, by)
  return NextResponse.json({ ok: true, message: check.message, keys: await stockKeyStatus() }, { headers: NO_STORE })
}
