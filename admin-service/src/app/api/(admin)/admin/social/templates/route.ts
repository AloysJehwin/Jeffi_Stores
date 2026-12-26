import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { fromPriceWords } from '@/lib/i18n/from-price'
import { listTemplates } from '@/lib/social/data'
import { TemplateSchema, saveTemplate } from '@/lib/social/library'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  const [templates, fromPrice] = await Promise.all([listTemplates(await socialOwner(admin)), fromPriceWords()])
  return NextResponse.json({ templates, fromPrice })
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const parsed = TemplateSchema.safeParse(await readJson(request))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid template' }, { status: 400 })
  return NextResponse.json({ template: await saveTemplate(await socialOwner(admin), parsed.data) })
}
