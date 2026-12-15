import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { TemplateSchema, deleteTemplate, saveTemplate } from '@/lib/social/library'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const parsed = TemplateSchema.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? t('api.social.invalidTemplate') }, { status: 400 })
  }
  const template = await saveTemplate(await socialOwner(admin), parsed.data, (await params).id)
  if (template) return NextResponse.json({ template })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  if (await deleteTemplate(await socialOwner(admin), (await params).id)) return NextResponse.json({ ok: true })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}
