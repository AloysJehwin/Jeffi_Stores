import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin, type AdminJWTPayload } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { applyDraftPatch, endsBeforeStart, homepageLockFrom, withHomepageDraft, type DraftSection, homepageDraftIdFrom, homepageDraftOr, noHomepageDraft } from '@/lib/catalog/homepage-draft'
import { getHomepagePlan, homepagePlanRefusal } from '@/lib/catalog/homepage-plan'
import { rowAudience } from '@/lib/catalog/homepage-sections'

export const dynamic = 'force-dynamic'

// `type` is deliberately absent: changing a section's type orphans its config, so the admin
// deletes and re-adds instead.
const COLUMN_MAP: Record<string, string> = {
  title: 'title',
  subtitle: 'subtitle',
  eyebrow: 'eyebrow',
  ctaLabel: 'cta_label',
  ctaUrl: 'cta_url',
  config: 'config',
  isActive: 'is_active',
  startsAt: 'starts_at',
  endsAt: 'ends_at',
}

const patchSchema = z.object({
  title: z.string().max(255).nullish(),
  subtitle: z.string().max(500).nullish(),
  eyebrow: z.string().max(100).nullish(),
  ctaLabel: z.string().max(100).nullish(),
  ctaUrl: z.string().max(2000).nullish(),
  config: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime().nullish(),
  endsAt: z.string().datetime().nullish(),
})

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

// `invalid` is translated at the response; the mutator is synchronous.
type PatchOutcome = { section: DraftSection } | { error: string; status: 403 } | { invalid: 'missing' | 'times' }

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await guard(request)
  if (admin instanceof NextResponse) return admin
  const { id } = await params

  const parsed = parseBody(patchSchema, await request.json())
  if (!parsed.ok) return parsed.response

  const updates: Record<string, unknown> = {}
  for (const [key, column] of Object.entries(COLUMN_MAP)) {
    if (!(key in parsed.data)) continue
    const raw = (parsed.data as Record<string, unknown>)[key]
    updates[column] = column === 'config' ? (raw ?? {}) : (raw ?? null)
  }
  if (Object.keys(updates).length === 0) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.noFields') }, { status: 400 })
  }

  const plan = await getHomepagePlan()
  const draftId = homepageDraftIdFrom(request)
  if (!draftId) return noHomepageDraft()
  const outcome = await withHomepageDraft<PatchOutcome>(draftId, admin.adminId, draft => {
    const section = draft.sections.find(s => s.id === id)
    if (!section) return { invalid: 'missing' }
    // Removing is still allowed, so a plan change never strands a section.
    const refused = homepagePlanRefusal(plan, { type: section.type, audience: rowAudience(section) })
    if (refused) return { error: refused, status: 403 }
    const next = { ...section, ...updates }
    if (endsBeforeStart(next.starts_at, next.ends_at)) {
      return { invalid: 'times' }
    }
    applyDraftPatch(section, updates)
    return { section }
  }, homepageLockFrom(admin, request)).catch(homepageDraftOr)
  if (outcome instanceof NextResponse) return outcome
  if ('invalid' in outcome) {
    const t = await getTranslations('admin.core')
    if (outcome.invalid === 'missing') return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
    return NextResponse.json({ error: t('api.homepageSections.endBeforeStart') }, { status: 400 })
  }
  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: outcome.status })

  return NextResponse.json({ section: outcome.section })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await guard(request)
  if (admin instanceof NextResponse) return admin
  const { id } = await params

  const draftId = homepageDraftIdFrom(request)
  if (!draftId) return noHomepageDraft()
  const saved = await withHomepageDraft(draftId, admin.adminId, draft => {
    draft.sections = draft.sections.filter(s => s.id !== id)
  }, homepageLockFrom(admin, request)).catch(homepageDraftOr)
  if (saved instanceof NextResponse) return saved
  return NextResponse.json({ success: true })
}
