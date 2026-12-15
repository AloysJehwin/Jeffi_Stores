import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listRecurringRuns } from '@/lib/social/recurring'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// A recurring post's run history, with the posts each run queued.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  const runs = await listRecurringRuns(await socialOwner(admin), (await params).id)
  if (runs) return NextResponse.json({ runs })
  const t = await getTranslations('admin.marketing')
  return NextResponse.json({ error: t('socialPosts.recurring.errors.notFound') }, { status: 404 })
}
