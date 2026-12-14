import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { CreatorsError, loadCreators, runCreatorAction, type CreatorAction } from '@/lib/social/creators'
import { notForEcom, socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

const ACTIONS = ['approve', 'remove', 'request_ad_permission', 'revoke_ad_permission']

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  const tenantId = await socialOwner(admin)
  return NextResponse.json(await loadCreators(tenantId))
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  const tenantId = await socialOwner(admin)
  const body = await readJson(request)
  if ((body?.network !== 'instagram' && body?.network !== 'facebook') || !ACTIONS.includes(body?.action)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownAction') }, { status: 400 })
  }
  try {
    return NextResponse.json(await runCreatorAction(tenantId, body as CreatorAction))
  } catch (e: any) {
    const status = e instanceof CreatorsError ? e.status : 502
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: String(e?.message ?? t('api.social.requestFailed')) }, { status })
  }
}
