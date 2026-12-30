import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { emptyDoc, normalizeDoc, pageRefKey, parsePageRefKey, surfaceAllows, type PageDoc } from '@jeffi/site-blocks'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getStorefrontContent } from '@/lib/catalog/site-controls'
import { upgradeCodeSections } from '@/lib/site/code/compile'
import { withFeedBlock } from '@/lib/site/feed-block'
import { getPublishedPage, getSiteDraft, siteEditorEnabled } from '@/lib/site/store'

export const dynamic = 'force-dynamic'

// GET ?key=<audience:web:page:slug>: one page as the visual editor opens it (infra/docs/plans/SITE_EDITOR_PLAN.md): the
// draft's version, else the published one, code sections as v2 trees. One responsive document per page: `phone` says
// whether the phone layout is that same document (the editor saves both), one of its own, or none (it follows desktop).
// Saving goes through PUT drafts/[id], which compiles every tree again.

const canon = (d: PageDoc) => JSON.stringify({ order: d.order, blocks: d.blocks }, (k, v) => (k === 'compiled' || k === 'tree' ? undefined : v))

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  if (!(await siteEditorEnabled())) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.editorOff') }, { status: 404 })
  }
  const draft = await getSiteDraft((await params).id)
  if (!draft) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.draftNotFound') }, { status: 404 })
  }
  const ref = parsePageRefKey(request.nextUrl.searchParams.get('key') ?? '')
  if (!ref || ref.surface !== 'web') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.openDesktopPage') }, { status: 400 })
  }
  const own = (k: string) => draft.docs.pages?.[k]
  const doc = normalizeDoc(own(pageRefKey(ref)) ?? (await getPublishedPage(ref))?.doc ?? emptyDoc())
  const phoneRef = { ...ref, surface: 'web_mobile' as const }
  const phoneDoc = surfaceAllows('web_mobile', ref.page) ? (own(pageRefKey(phoneRef)) ?? (await getPublishedPage(phoneRef))?.doc ?? null) : null
  const phone = !phoneDoc ? 'none' : canon(normalizeDoc(phoneDoc)) === canon(doc) ? 'same' : 'own'
  // Compared first: the homepage's feed block is added for the editor, stored with the next save.
  const opened = withFeedBlock(doc, ref, (await getStorefrontContent()).homeFeedEnabled)
  return NextResponse.json({ doc: upgradeCodeSections(opened, ref.page), phone })
}
