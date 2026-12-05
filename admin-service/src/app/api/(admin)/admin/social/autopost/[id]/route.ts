import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { readJson } from '@/lib/channels/route'
import { RuleSchema, deleteRule, saveRule } from '@/lib/social/library'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const parsed = RuleSchema.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? t('api.social.invalidRule') }, { status: 400 })
  }
  const rule = await saveRule(await resolveTenantId(), parsed.data, (await params).id)
  if (rule) return NextResponse.json({ rule })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (await deleteRule(await resolveTenantId(), (await params).id)) return NextResponse.json({ ok: true })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}
