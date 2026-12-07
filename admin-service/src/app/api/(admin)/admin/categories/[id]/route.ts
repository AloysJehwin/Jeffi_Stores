import { NextRequest, NextResponse } from 'next/server'
import { query, queryOne } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { suggestIcon } from '@/lib/shared/icon-suggest'
import { canUseAi } from '@/lib/auth/ai-scope'
import { resolveCategoryGoogleCategory } from '@/lib/catalog/google-taxonomy'
import { revalidatePath } from 'next/cache'
import { actorOf, draftLockResponse, epochFrom, withDraftPublish } from '@/lib/admin/draft-locks'
import { recordDirectRevision } from '@/lib/admin/entity-revisions'
import { applyCategoryProfile, categoryContentOf, reorderIntervalDays } from '@/lib/catalog/category-draft'
import { CATEGORY_PROFILE_FIELDS } from '@/lib/catalog/category-fields'
import { parseBodyFields } from '@/lib/catalog/entity-fields'
import { adminApi } from '@/lib/i18n/api-text'
import { trackTranslations } from '@/lib/i18n/content/save'

const poolDb = { query: (t: string, p?: unknown[]) => query(t, p) } as any

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'categories:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const body = await req.json()

  // Publish a create-draft: flip is_draft = false (+ is_active) without requiring the full body.
  if (body.is_draft === false && body.name === undefined) {
    const created = await trackTranslations('category', [])
    try {
      await withDraftPublish(
        actorOf(admin),
        'category',
        id,
        db =>
          db.query(
            `UPDATE categories SET is_draft = false, is_active = COALESCE($2::boolean, is_active) WHERE id = $1`,
            [id, typeof body.is_active === 'boolean' ? body.is_active : null]
          ),
        { epoch: epochFrom(req) }
      )
    } catch (err) {
      const locked = draftLockResponse(err)
      if (locked) return locked
      throw err
    }
    await created([id])
    revalidatePath('/admin/categories')
    const updated = await queryOne<any>('SELECT * FROM categories WHERE id = $1', [id])
    return NextResponse.json(updated)
  }

  const before = await queryOne<any>('SELECT * FROM categories WHERE id = $1', [id])
  if (!before) return NextResponse.json({ error: await adminApi('categoryNotFound') }, { status: 404 })
  // A body may carry only what changed (the list's status toggle, its policy row): every key it leaves out keeps the
  // stored value, so the list never writes its translated name or description back.
  const {
    name = before.name,
    description = before.description,
    parent_id = before.parent_category_id,
    display_order = before.display_order,
    sku_prefix = before.sku_prefix,
    is_active = before.is_active,
    google_product_category = before.google_product_category,
    icon_name = before.icon_name,
    return_allowed = before.return_allowed,
    return_window_days = before.return_window_days,
    replacement_allowed = before.replacement_allowed,
    replacement_window_days = before.replacement_window_days,
    hero_image_mobile,
    hero_image_desktop,
  } = body

  if (!name?.trim()) return NextResponse.json({ error: await adminApi('nameRequired') }, { status: 400 })

  const slug =
    'name' in body || !before.slug
      ? name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : before.slug
  const skuPrefix = (sku_prefix || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null
  const iconToUse =
    icon_name?.trim() ||
    (canUseAi(admin.role, admin.scopes, 'categories:write') ? await suggestIcon(name.trim()) : 'Package')

  const googleCategory = await resolveCategoryGoogleCategory(google_product_category, {
    name: name.trim(),
    description,
    parentId: parent_id || null,
    ai: canUseAi(admin.role, admin.scopes, 'categories:write'),
  })

  const retAllowed = return_allowed == null ? null : !!return_allowed
  const retDays = return_allowed == null ? null : Math.max(1, parseInt(return_window_days) || 7)
  const replAllowed = replacement_allowed == null ? null : !!replacement_allowed
  const replDays = replacement_allowed == null ? null : Math.max(1, parseInt(replacement_window_days) || 7)

  const translations = await trackTranslations('category', [id])
  await query(
    `UPDATE categories SET
      name = $1, slug = $2, description = $3, parent_category_id = $4,
      sku_prefix = $5, display_order = $6, is_active = $7, google_product_category = $8,
      icon_name = $9, return_allowed = $10, return_window_days = $11,
      replacement_allowed = $12, replacement_window_days = $13, updated_at = $14,
      hero_image_mobile = COALESCE($16, hero_image_mobile),
      hero_image_desktop = COALESCE($17, hero_image_desktop),
      reorder_interval_days = CASE WHEN $18::boolean THEN $19::integer ELSE reorder_interval_days END
    WHERE id = $15`,
    [
      name.trim(),
      slug,
      description || null,
      parent_id || null,
      skuPrefix,
      parseInt(display_order) || 0,
      !!is_active,
      googleCategory,
      iconToUse,
      retAllowed,
      retDays,
      replAllowed,
      replDays,
      new Date().toISOString(),
      id,
      hero_image_mobile || null,
      hero_image_desktop || null,
      'reorder_interval_days' in body,
      reorderIntervalDays(body.reorder_interval_days),
    ]
  )
  // Profile columns (category-fields.ts): only the keys the body carries.
  await applyCategoryProfile(poolDb, id, parseBodyFields(CATEGORY_PROFILE_FIELDS, body))
  await translations()

  revalidatePath('/admin/categories')

  if ('is_active' in body && before.is_active !== !!is_active) {
    await query('UPDATE products SET is_active = $1 WHERE category_id = $2', [!!is_active, id])
    const subcatIds = await query<{ id: string }>('SELECT id FROM categories WHERE parent_category_id = $1', [id])
    for (const sub of subcatIds.rows) {
      await query('UPDATE products SET is_active = $1 WHERE category_id = $2', [!!is_active, sub.id])
    }
  }

  const updated = await queryOne<any>('SELECT * FROM categories WHERE id = $1', [id])
  // Drafts open on this category see who changed what when they publish.
  if (updated)
    await recordDirectRevision({ type: 'category', id, before: categoryContentOf(before), after: categoryContentOf(updated), actorAdminId: admin.adminId })

  return NextResponse.json(updated)
}
