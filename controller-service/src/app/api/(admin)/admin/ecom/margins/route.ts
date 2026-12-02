import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { loadMargins, saveMargin } from '@/lib/billing/margins'

export const dynamic = 'force-dynamic'

// Platform margins on AI calls and shipping (percent over cost). Platform admin only; writes need ecom_billing:write.
function platformOnly(admin: Awaited<ReturnType<typeof requireAdminScope>>) {
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return admin
}

export async function GET(req: NextRequest) {
  const admin = platformOnly(await requireAdminScope(req, 'ecom_billing:read'))
  if (admin instanceof NextResponse) return admin
  try {
    const m = await loadMargins(true)
    return NextResponse.json({ ai: m.ai, shipping: m.shipping })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const admin = platformOnly(await requireAdminScope(req, 'ecom_billing:write'))
  if (admin instanceof NextResponse) return admin
  const b = await req.json().catch(() => ({}))
  const kind = b.kind === 'ai' || b.kind === 'shipping' ? (b.kind as 'ai' | 'shipping') : null
  const pct = b.marginPct
  if (!kind) return NextResponse.json({ error: "kind must be 'ai' or 'shipping'" }, { status: 400 })
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 1000)
    return NextResponse.json({ error: 'marginPct must be a number from 0 to 1000' }, { status: 400 })
  try {
    await saveMargin(kind, pct)
    const m = await loadMargins(true)
    return NextResponse.json({ ai: m.ai, shipping: m.shipping })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
