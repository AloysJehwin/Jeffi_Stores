import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { createSiteDraft, listSiteDrafts } from '@/lib/site/store'
import { requireAdminScope } from '@/lib/auth/jwt'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ drafts: await listSiteDrafts() })
}

const Body = z.object({ title: z.string().max(120).nullish() })

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.draftNameTooLong') }, { status: 400 })
  }
  return NextResponse.json({ id: await createSiteDraft(admin.adminId, parsed.data.title) })
}
