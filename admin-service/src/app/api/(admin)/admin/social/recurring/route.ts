import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { readJson } from '@/lib/channels/route'
import { RecurringSchema, listRecurring, saveRecurring } from '@/lib/social/recurring'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// Recurring posts of the store (or, for a controller member, ecom's).
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ rules: await listRecurring(await socialOwner(admin)) })
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const parsed = RecurringSchema.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.marketing')
    const key = parsed.error.issues[0]?.message
    return NextResponse.json({ error: t.has(`socialPosts.recurring.errors.${key}`) ? t(`socialPosts.recurring.errors.${key}`) : t('socialPosts.recurring.errors.invalid') }, { status: 400 })
  }
  // Like a composed post: without approve rights every run waits for approval.
  const data = { ...parsed.data, requireApproval: !hasScope(admin.role, admin.scopes, 'social:approve') || !!parsed.data.requireApproval }
  const rule = await saveRecurring(await socialOwner(admin), data, { createdBy: admin.email ?? admin.adminId ?? null })
  return NextResponse.json({ rule })
}
