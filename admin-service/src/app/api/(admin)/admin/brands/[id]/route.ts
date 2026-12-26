import { NextRequest, NextResponse } from 'next/server'
import { query, queryOne } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { actorOf, draftLockResponse, epochFrom, withDraftPublish } from '@/lib/admin/draft-locks'
import { recordDirectRevision } from '@/lib/admin/entity-revisions'
import { applyBrandProfile, brandContentOf } from '@/lib/catalog/brand-draft'
import { BRAND_PROFILE_FIELDS } from '@/lib/catalog/brand-fields'
import { parseBodyFields } from '@/lib/catalog/entity-fields'
import { switchOnSale } from '@/lib/catalog/on-sale-switch'
import { adminApi } from '@/lib/i18n/api-text'
import { trackTranslations } from '@/lib/i18n/content/save'

const poolDb = { query: (t: string, p?: unknown[]) => query(t, p) } as any

const patchSchema = z
  .object({
    name: zNonEmpty.optional(),
    slug: zNonEmpty.optional(),
  })
  .refine(d => d.name !== undefined || d.slug !== undefined, {
    message: 'At least one field is required',
  })

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'brands:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const body = await req.json()

  // Publish a create-draft: flip is_draft = false (+ is_active) without requiring the full body.
  if (body.is_draft === false && body.name === undefined) {
    const created = await trackTranslations('brand', [])
    try {
      await withDraftPublish(
        actorOf(admin),
        'brand',
        id,
        db =>
          db.query(`UPDATE brands SET is_draft = false, is_active = COALESCE($2::boolean, is_active) WHERE id = $1`, [
            id,
            typeof body.is_active === 'boolean' ? body.is_active : null,
          ]),
        { epoch: epochFrom(req) }
      )
    } catch (err) {
      const locked = draftLockResponse(err)
      if (locked) return locked
      throw err
    }
    await created([id])
    revalidatePath('/admin/brands')
    const updated = await queryOne<any>('SELECT * FROM brands WHERE id = $1', [id])
    return NextResponse.json(updated)
  }

  const existingBrand = await queryOne<any>('SELECT * FROM brands WHERE id = $1', [id])
  // As with a category: a body may carry only what changed (the list's switch), a key it leaves out keeps the stored value.
  const {
    name = existingBrand?.name,
    slug = 'name' in body ? undefined : existingBrand?.slug,
    description = existingBrand?.description,
    website = existingBrand?.website,
    logo_url = existingBrand?.logo_url,
    is_active = existingBrand?.is_active,
    return_allowed = existingBrand?.return_allowed,
    return_window_days = existingBrand?.return_window_days,
    replacement_allowed = existingBrand?.replacement_allowed,
    replacement_window_days = existingBrand?.replacement_window_days,
  } = body

  if (!name?.trim()) return NextResponse.json({ error: await adminApi('nameRequired') }, { status: 400 })

  const parsed = parseBody(patchSchema, { name, slug: body.slug })
  if (!parsed.ok) return parsed.response

  const computedSlug =
    slug?.trim() ||
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')

  const translations = await trackTranslations('brand', [id])
  await query(
    `UPDATE brands SET
      name = $1, slug = $2, description = $3, website = $4, logo_url = $5, is_active = $6,
      return_allowed = $7, return_window_days = $8, replacement_allowed = $9, replacement_window_days = $10
    WHERE id = $11`,
    [
      name.trim(),
      computedSlug,
      description || null,
      website || null,
      logo_url || null,
      !!is_active,
      !!return_allowed,
      Math.max(1, parseInt(return_window_days) || 7),
      !!replacement_allowed,
      Math.max(1, parseInt(replacement_window_days) || 7),
      id,
    ]
  )
  // Profile columns (brand-fields.ts): only the keys the body carries.
  await applyBrandProfile(poolDb, id, parseBodyFields(BRAND_PROFILE_FIELDS, body))
  await translations()

  if (existingBrand && existingBrand.is_active !== !!is_active) await switchOnSale(poolDb, 'brand', id, !!is_active)

  revalidatePath('/admin/brands')

  const updated = await queryOne<any>('SELECT * FROM brands WHERE id = $1', [id])
  // Drafts open on this brand see who changed what when they publish.
  if (existingBrand && updated)
    await recordDirectRevision({ type: 'brand', id, before: brandContentOf(existingBrand), after: brandContentOf(updated), actorAdminId: admin.adminId })

  return NextResponse.json(updated)
}
