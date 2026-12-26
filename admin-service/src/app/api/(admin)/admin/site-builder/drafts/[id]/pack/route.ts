import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { applySitePack } from '@/lib/site/apply-pack'
import { layoutsOf, pagesGoingBack } from '@/lib/site/left-behind'
import { SiteDocInvalid } from '@/lib/site/store'
import { applyThemeToDraft } from '@/lib/site/themes/apply'
import { THEME_PACK_PREFIX } from '@/lib/site/themes/catalog'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Ctx = { params: Promise<{ id: string }> }
const Body = z.object({ packId: z.string().max(80) })

async function notFound(key: 'api.siteBuilder.unknownPack' | 'api.common.draftNotFound') {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t(key) }, { status: 404 })
}

// GET ?packId=: { back }, the pages of the draft's present design that this one lacks and takes back to the built-in
// page. The editor names their number before it applies the pack.
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const brings = await layoutsOf(request.nextUrl.searchParams.get('packId') ?? '')
  if (!brings) return notFound('api.siteBuilder.unknownPack')
  try {
    return NextResponse.json({ back: await pagesGoingBack((await params).id, brings) })
  } catch (err) {
    if (err instanceof Error && err.message === 'Draft not found') return notFound('api.common.draftNotFound')
    throw err
  }
}

// POST { packId }: apply a site pack to the draft: every page it has (desktop and phone) and its theme. Live only on publish.
// A ready-made theme comes as `theme:<style>.<palette>` (lib/site/themes): its pages and palette, the same way.
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.pickPack') }, { status: 400 })
  }
  try {
    const { packId } = parsed.data
    const applied = packId.startsWith(THEME_PACK_PREFIX)
      ? await applyThemeToDraft((await params).id, packId.slice(THEME_PACK_PREFIX.length), admin.adminId).then(r => r && { pages: r.pages, audience: 'store' as const })
      : await applySitePack((await params).id, packId, admin.adminId)
    if (!applied) return notFound('api.siteBuilder.unknownPack')
    return NextResponse.json(applied)
  } catch (err) {
    if (err instanceof SiteDocInvalid) return NextResponse.json({ error: err.message, issues: err.issues }, { status: 400 })
    if (err instanceof Error && err.message === 'Draft not found') return notFound('api.common.draftNotFound')
    throw err
  }
}
