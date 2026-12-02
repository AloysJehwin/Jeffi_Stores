import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { readJson } from '@/lib/channels/route'
import { CreatorsError, loadCreators, runCreatorAction, type CreatorAction } from '@/lib/social/creators'

export const dynamic = 'force-dynamic'

const ACTIONS = ['approve', 'remove', 'request_ad_permission', 'revoke_ad_permission']

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  const tenantId = await resolveTenantId()
  if (!tenantId) return NextResponse.json({ error: 'No store selected' }, { status: 400 })
  return NextResponse.json(await loadCreators(tenantId))
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const tenantId = await resolveTenantId()
  if (!tenantId) return NextResponse.json({ error: 'No store selected' }, { status: 400 })
  const body = await readJson(request)
  if ((body?.network !== 'instagram' && body?.network !== 'facebook') || !ACTIONS.includes(body?.action)) {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }
  try {
    return NextResponse.json(await runCreatorAction(tenantId, body as CreatorAction))
  } catch (e: any) {
    const status = e instanceof CreatorsError ? e.status : 502
    return NextResponse.json({ error: String(e?.message ?? 'Request failed') }, { status })
  }
}
