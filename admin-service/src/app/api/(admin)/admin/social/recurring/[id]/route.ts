import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { readJson } from '@/lib/channels/route'
import { RecurringSchema, StatusSchema, deleteRecurring, saveRecurring, setRecurringStatus } from '@/lib/social/recurring'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// {status} alone pauses or resumes; anything else replaces the rule.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const owner = await socialOwner(admin)
  const id = (await params).id
  const t = await getTranslations('admin.marketing')
  if (body && typeof body === 'object' && Object.keys(body).length === 1 && 'status' in body) {
    const s = StatusSchema.safeParse(body)
    if (!s.success) return NextResponse.json({ error: t('socialPosts.recurring.errors.invalid') }, { status: 400 })
    const rule = await setRecurringStatus(owner, id, s.data.status)
    return rule ? NextResponse.json({ rule }) : NextResponse.json({ error: t('socialPosts.recurring.errors.notFound') }, { status: 404 })
  }
  const parsed = RecurringSchema.safeParse(body)
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.message
    return NextResponse.json({ error: t.has(`socialPosts.recurring.errors.${key}`) ? t(`socialPosts.recurring.errors.${key}`) : t('socialPosts.recurring.errors.invalid') }, { status: 400 })
  }
  const data = { ...parsed.data, requireApproval: !hasScope(admin.role, admin.scopes, 'social:approve') || !!parsed.data.requireApproval }
  const rule = await saveRecurring(owner, data, { id })
  return rule ? NextResponse.json({ rule }) : NextResponse.json({ error: t('socialPosts.recurring.errors.notFound') }, { status: 404 })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (await deleteRecurring(await socialOwner(admin), (await params).id)) return NextResponse.json({ ok: true })
  const t = await getTranslations('admin.marketing')
  return NextResponse.json({ error: t('socialPosts.recurring.errors.notFound') }, { status: 404 })
}
