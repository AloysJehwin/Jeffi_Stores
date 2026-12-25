import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { PAGE_KEYS, SITE_AUDIENCES, SITE_SURFACES } from '@jeffi/site-blocks'
import { requireAdminScope } from '@/lib/auth/jwt'
import { builtInTemplates, deleteTemplate, saveTemplate, savedTemplates } from '@/lib/site/templates'
import { themeAvailability } from '@/lib/site/themes/pages'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { noAppDenial } from '../_no-app'

export const dynamic = 'force-dynamic'

// GET: built-in templates and the ones this store saved, and the ready-made themes whose pages are ready (lib/site/themes;
// applied through drafts/[id]/pack). POST: "save as my template". DELETE ?id=: remove a saved one.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ builtIn: builtInTemplates((await getStoreRegion()).isIndia), saved: await savedTemplates(), themes: themeAvailability('store') })
}

const Page = z.object({
  audience: z.enum(SITE_AUDIENCES as [string, ...string[]]),
  surface: z.enum(SITE_SURFACES as [string, ...string[]]),
  page: z.enum(PAGE_KEYS),
  doc: z.object({ blocks: z.record(z.string(), z.unknown()), order: z.array(z.string()) }).passthrough(),
})
const Body = z
  .object({ name: z.string().trim().min(2).max(120), description: z.string().max(500).nullish(), kind: z.literal('block').optional(), pages: z.array(Page).min(1).max(40) })
  .refine(b => b.kind !== 'block' || (b.pages.length === 1 && b.pages[0].doc.order.length === 1), 'A saved block is one block')

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.templateRequirements') }, { status: 400 })
  }
  const noApp = await noAppDenial(...parsed.data.pages.map(p => p.surface))
  if (noApp) return noApp
  return NextResponse.json({ id: await saveTemplate(parsed.data as never, admin.adminId) })
}

export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.builtInUndeletable') }, { status: 400 })
  }
  if (await deleteTemplate(id)) return NextResponse.json({ ok: true })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.siteBuilder.templateNotFound') }, { status: 404 })
}
