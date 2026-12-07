import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { isContentEntity, type ContentEntityName } from '@/lib/i18n/content/registry'
import { aiTranslationAllowed, getTranslationPanel, saveHumanTranslation, translateRecord, TranslationInputError } from '@/lib/i18n/content/admin'

export const dynamic = 'force-dynamic'

// Literal scopes per entity (the static scope audit reads them); a test pins them to the registry.
const READ_SCOPE: Record<ContentEntityName, string> = {
  product: 'products:read',
  category: 'categories:read',
  brand: 'brands:read',
  catalog_term: 'products:read',
  product_faq: 'products:read',
  category_faq: 'categories:read',
  product_media: 'products:read',
  review: 'reviews:read',
  site_page: 'settings:read',
  homepage_section: 'settings:read',
  hero_slide: 'settings:read',
  store_text: 'settings:read',
  store_policy: 'settings:read',
  coupon: 'coupons:read',
  offer: 'coupons:read',
  payment_offer: 'coupons:read',
  campaign: 'campaigns:read',
  broadcast: 'mailer:read',
}
const WRITE_SCOPE: Record<ContentEntityName, string> = {
  product: 'products:write',
  category: 'categories:write',
  brand: 'brands:write',
  catalog_term: 'products:write',
  product_faq: 'products:write',
  category_faq: 'categories:write',
  product_media: 'products:write',
  review: 'reviews:write',
  site_page: 'settings:write',
  homepage_section: 'settings:write',
  hero_slide: 'settings:write',
  store_text: 'settings:write',
  store_policy: 'settings:write',
  coupon: 'coupons:write',
  offer: 'coupons:write',
  payment_offer: 'coupons:write',
  campaign: 'campaigns:write',
  broadcast: 'mailer:write',
}

const bad = (error: string, code?: string) => NextResponse.json({ error, ...(code ? { code } : {}) }, { status: 400 })

function target(entity: unknown, id: unknown): { entity: ContentEntityName; id: string } | null {
  if (typeof entity !== 'string' || !isContentEntity(entity)) return null
  if (typeof id !== 'string' || !id.trim()) return null
  return { entity, id: id.trim() }
}

async function readBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null)
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
}

const optString = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const url = new URL(req.url)
  const t = target(url.searchParams.get('entity'), url.searchParams.get('id'))
  if (!t) return bad('Unknown entity or missing id')
  if (!hasScope(admin.role, admin.scopes, READ_SCOPE[t.entity])) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const panel = await getTranslationPanel(t.entity, t.id)
  if (!panel) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(panel)
}

export async function PUT(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await readBody(req)
  const t = target(body?.entity, body?.id)
  if (!body || !t) return bad('Unknown entity or missing id')
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[t.entity])) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const field = optString(body.field)
  const locale = optString(body.locale)
  if (!field || !locale || typeof body.text !== 'string') return bad('field, locale and text are required')
  try {
    await saveHumanTranslation({ ...t, field, locale, text: body.text, adminId: admin.adminId })
  } catch (err) {
    if (err instanceof TranslationInputError) return bad(err.message, err.code)
    throw err
  }
  return NextResponse.json({ ok: true })
}

// { entity, id, engine, fields?, locale?, force?, resume? }: translates a bounded step of what was asked for and says
// what is left and what it cost.
export async function POST(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await readBody(req)
  const t = target(body?.entity, body?.id)
  if (!body || !t) return bad('Unknown entity or missing id')
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[t.entity])) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const { engine } = body
  if (engine !== 'free' && engine !== 'ai') return bad('engine must be free or ai')
  if (engine === 'ai' && !(await aiTranslationAllowed())) {
    return NextResponse.json({ error: (await getTranslations('common'))('apiErrors.aiNotInPlan') }, { status: 403 })
  }
  const fields = Array.isArray(body.fields) ? body.fields.filter((f): f is string => typeof f === 'string' && !!f) : undefined
  try {
    return NextResponse.json(
      await translateRecord({
        ...t,
        engine,
        fields: fields?.length ? fields : undefined,
        locale: optString(body.locale),
        force: body.force === true,
        resume: body.resume === true,
      })
    )
  } catch (err) {
    if (err instanceof TranslationInputError) return bad(err.message, err.code)
    throw err
  }
}
