import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { z } from 'zod'
import { friendlyProductDbMsg, msgText } from '@/lib/catalog/product-validation'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { actorOf, lockNewDraft } from '@/lib/admin/draft-locks'
import { adminApi } from '@/lib/i18n/api-text'

const createDraftSchema = z.object({
  name: zNonEmpty,
})

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'products:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const rawBody = await request.json().catch(() => null)
    if (!rawBody) return NextResponse.json({ error: await adminApi('invalidJsonBody') }, { status: 400 })

    const parsed = parseBody(createDraftSchema, rawBody)
    if (!parsed.ok) return parsed.response

    const { name } = rawBody
    if (!name?.trim()) return NextResponse.json({ error: await adminApi('nameRequired') }, { status: 400 })

    const trimmed = name.trim()
    const slug =
      trimmed
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') +
      '-' +
      Date.now().toString(36)
    // A create-draft: Drafts section only, never the live list or storefront, until published.
    // Temporary SKU — will be replaced when the admin saves with brand/category selected
    const nameSlug = trimmed
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 16)
    const sku = (nameSlug || 'DRAFT') + '-' + Date.now().toString(36).toUpperCase().slice(-4)

    const product = await queryOne<{ id: string }>(
      `INSERT INTO products (name, slug, sku, base_price, mrp, gst_percentage, is_active, is_draft, is_featured, has_variants)
       VALUES ($1, $2, $3, 0, 0, 18, false, true, false, false)
       RETURNING id`,
      [trimmed, slug, sku]
    )

    if (!product) throw new Error('Insert failed')
    await lockNewDraft(actorOf(admin), 'product', product.id)

    return NextResponse.json({ id: product.id, name: trimmed, sku })
  } catch (e: any) {
    console.error('[product-draft-stub] create failed', e)
    const friendly = friendlyProductDbMsg(e)
    return NextResponse.json(
      { error: friendly ? msgText(await getTranslations('admin.commerce'), friendly) : e?.message || (await adminApi('failedToCreateDraftProduct')) },
      { status: friendly ? 400 : 500 }
    )
  }
}
