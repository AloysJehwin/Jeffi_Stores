import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { storeHasApp } from '@/lib/site/app-surface'
import { randomUUID } from 'crypto'
import { authenticateAdmin, type AdminJWTPayload } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import {
  HOMEPAGE_AUDIENCES,
  HOMEPAGE_PAGES,
  HOMEPAGE_SURFACES,
  PLACEMENT_DEFAULT_AFTER,
  SECTION_META,
  SECTION_TYPES,
  rowAudience,
  rowPage,
  rowSurface,
  sectionTypesFor,
  type SectionType,
} from '@/lib/catalog/homepage-sections'
import { getHomepagePlan, homepagePlanRefusal } from '@/lib/catalog/homepage-plan'
import {
  applyDraftLayout,
  endsBeforeStart,
  getEditableHomepage,
  homepageLockFrom,
  nextDisplayOrderOn,
  withHomepageDraft,
  type DraftSection,
  homepageDraftIdFrom,
  homepageDraftOr,
  noHomepageDraft,
} from '@/lib/catalog/homepage-draft'

export const dynamic = 'force-dynamic'

async function guard(request: NextRequest): Promise<AdminJWTPayload | NextResponse> {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return admin
}

export async function GET(request: NextRequest) {
  const admin = await guard(request)
  if (admin instanceof NextResponse) return admin
  const { sections } = await getEditableHomepage(homepageDraftIdFrom(request))
  return NextResponse.json({ sections })
}

const bodySchema = z.object({
  type: z.enum(SECTION_TYPES as [string, ...string[]]),
  title: z.string().max(255).nullish(),
  subtitle: z.string().max(500).nullish(),
  eyebrow: z.string().max(100).nullish(),
  ctaLabel: z.string().max(100).nullish(),
  ctaUrl: z.string().max(2000).nullish(),
  config: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime().nullish(),
  endsAt: z.string().datetime().nullish(),
  /** The surface layout the section joins (each surface has its own). */
  surface: z.enum(HOMEPAGE_SURFACES as [string, ...string[]]).optional(),
  page: z.enum(HOMEPAGE_PAGES as [string, ...string[]]).optional(),
  audience: z.enum(HOMEPAGE_AUDIENCES as [string, ...string[]]).optional(),
})

export async function POST(request: NextRequest) {
  const admin = await guard(request)
  if (admin instanceof NextResponse) return admin

  const parsed = parseBody(bodySchema, await request.json())
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  if (endsBeforeStart(d.startsAt, d.endsAt)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.homepageSections.endBeforeStart') }, { status: 400 })
  }

  const page = rowPage({ page: d.page })
  const audience = rowAudience({ audience: d.audience })
  const type = d.type as SectionType
  const refused = homepagePlanRefusal(await getHomepagePlan(), { type, audience })
  if (refused) return NextResponse.json({ error: refused }, { status: 403 })
  if (audience === 'business' && page !== 'home') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.homepageSections.noListingPages') }, { status: 400 })
  }
  if (!sectionTypesFor('all', page, audience).includes(type)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.homepageSections.notOnPage', { label: SECTION_META[type].label }) }, { status: 400 })
  }
  // Listing sections sit between the products; start them after the first few rows.
  const config: Record<string, unknown> =
    page === 'home' || d.config?.placement
      ? { ...(d.config ?? {}) }
      : { ...d.config, placement: { after: PLACEMENT_DEFAULT_AFTER } }
  const surface = rowSurface({ surface: d.surface })
  if (surface === 'app' && !(await storeHasApp())) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.noApp') }, { status: 403 })
  }
  const draftId = homepageDraftIdFrom(request)
  if (!draftId) return noHomepageDraft()
  const section = await withHomepageDraft(draftId, admin.adminId, draft => {
    const now = new Date().toISOString()
    const row: DraftSection = {
      id: randomUUID(),
      type,
      surface,
      page,
      audience,
      title: d.title ?? null,
      subtitle: d.subtitle ?? null,
      eyebrow: d.eyebrow ?? null,
      cta_label: d.ctaLabel ?? null,
      cta_url: d.ctaUrl ?? null,
      config,
      display_order: nextDisplayOrderOn(draft.sections, page, audience, surface),
      is_active: d.isActive ?? true,
      starts_at: d.startsAt ?? null,
      ends_at: d.endsAt ?? null,
      created_at: now,
      updated_at: now,
    }
    draft.sections.push(row)
    return row
  }, homepageLockFrom(admin, request)).catch(homepageDraftOr)
  if (section instanceof NextResponse) return section

  return NextResponse.json({ section })
}

export async function PATCH(request: NextRequest) {
  const admin = await guard(request)
  if (admin instanceof NextResponse) return admin

  const body = await request.json().catch(() => ({}))
  const order: string[] = Array.isArray(body?.order) ? body.order : []
  if (order.length === 0) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.homepageSections.orderRequired') }, { status: 400 })
  }
  // `sides`: { [id]: 'full' | 'left' | 'right' } — a left followed by a right makes a two-column row.
  const sides: Record<string, unknown> = body?.sides && typeof body.sides === 'object' ? body.sides : {}

  const draftId = homepageDraftIdFrom(request)
  if (!draftId) return noHomepageDraft()
  const saved = await withHomepageDraft(draftId, admin.adminId, draft => {
    draft.sections = applyDraftLayout(draft.sections, order, sides)
  }, homepageLockFrom(admin, request)).catch(homepageDraftOr)
  if (saved instanceof NextResponse) return saved

  return NextResponse.json({ success: true })
}
