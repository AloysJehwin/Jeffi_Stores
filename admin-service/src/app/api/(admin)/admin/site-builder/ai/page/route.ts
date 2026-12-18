import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { PAGE_KEYS, SITE_AUDIENCES, pageRefKey, type PageKey, type SiteAudience, type SiteSurface } from '@jeffi/site-blocks'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { aiDenial } from '@/lib/auth/ai-scope'
import { AI_UNAVAILABLE_CODE, AI_UNAVAILABLE_MESSAGE, siteAiAvailable } from '@/lib/site/ai-status'
import { PageRedoRefused, pageRedoStatus, startPageRedo } from '@/lib/site/studio/redesign'
import { pageWords } from '@/lib/site/studio/keep-words'
import { getPublishedPage, getSiteDraft } from '@/lib/site/store'
import { hasScope } from '@/lib/auth/scopes'

export const dynamic = 'force-dynamic'

const Body = z.object({
  draftId: z.string().uuid(),
  ref: z.object({ audience: z.enum(SITE_AUDIENCES as [string, ...string[]]), page: z.enum(PAGE_KEYS) }),
  // The layouts that take the new page: the one open, and its twin while "Same on phone" links them.
  surfaces: z.array(z.enum(['web', 'web_mobile'])).min(1).max(2).default(['web', 'web_mobile']),
  // "Keep my words": the words on the page as it is now go to the AI, to reuse where they fit.
  keepWords: z.boolean().optional(),
})

// POST: one page of a draft (or its product card) designed again the AI Site Studio way, planned afresh and written
// section by section in the background into the draft (lib/site/studio/redesign.ts startPageRedo). Billed to the
// store's AI wallet like any Site Builder AI, never the whole-site free generation, and stopped at a page's budget.
// 202 at once; GET ?draft= polls the job, and the editor then loads the page as an undoable change.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const denied = aiDenial(admin.role, admin.scopes, 'settings:write')
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.openDraftPage') }, { status: 400 })
  }
  if (!(await siteAiAvailable())) return NextResponse.json({ error: AI_UNAVAILABLE_MESSAGE, code: AI_UNAVAILABLE_CODE }, { status: 503 })
  const { draftId, ref, surfaces, keepWords } = parsed.data
  try {
    const words = keepWords ? await draftPageWords(draftId, { audience: ref.audience as SiteAudience, page: ref.page as PageKey }, surfaces[0] as SiteSurface) : []
    const job = await startPageRedo(draftId, { audience: ref.audience as SiteAudience, page: ref.page as PageKey }, surfaces as SiteSurface[], admin.adminId, { keepWords: words })
    return NextResponse.json({ job }, { status: 202 })
  } catch (err) {
    if (err instanceof PageRedoRefused) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}

/** The words on the draft's page as it is now (else the published one). */
async function draftPageWords(draftId: string, ref: { audience: SiteAudience; page: PageKey }, surface: SiteSurface): Promise<string[]> {
  const full = { ...ref, surface, slug: '' }
  const draft = await getSiteDraft(draftId)
  return pageWords(draft?.docs.pages?.[pageRefKey(full)] ?? (await getPublishedPage(full))?.doc ?? null)
}

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const id = request.nextUrl.searchParams.get('draft') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteBuilder.unknownDraft') }, { status: 400 })
  }
  return NextResponse.json({ job: await pageRedoStatus(id) })
}
