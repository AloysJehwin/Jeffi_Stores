import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getBrochureProductsByIds } from '@/lib/queries'
import { generateBrochurePDF, loadBrochureStore } from '@/lib/documents/brochure-pdf'

export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Generates the catalogue brochure PDF from the admin's final product selection.
 * Body: { productIds: string[], showPrices: boolean, title?: string }. The ids
 * are the products left checked in the popup (section 2).
 */
export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'products:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.brochure.invalidRequestBody') }, { status: 400 })
    }

    const productIds: unknown = body.productIds
    const showPrices = body.showPrices === true
    const title = typeof body.title === 'string' ? body.title.slice(0, 120) : undefined
    const promo = typeof body.promo === 'string' ? body.promo.slice(0, 140) : undefined

    if (!Array.isArray(productIds) || productIds.length === 0) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.brochure.selectProduct') }, { status: 400 })
    }

    const ids = productIds.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v))
    if (ids.length === 0) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.brochure.invalidSelection') }, { status: 400 })
    }

    const products = await getBrochureProductsByIds(ids)
    if (products.length === 0) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.brochure.noMatch') }, { status: 404 })
    }

    const store = await loadBrochureStore()
    const pdfBuffer = await generateBrochurePDF(products, { store, title, promo, showPrices })

    // Unique filename per brochure: <title-slug>-<date>-<random>.pdf
    const slug =
      (title || 'brochure')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'brochure'
    const stamp = new Date().toISOString().slice(0, 10)
    const rand = Math.random().toString(36).slice(2, 8)
    const filename = `${slug}-${stamp}-${rand}.pdf`
    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(pdfBuffer.length),
      },
    })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: e?.message || t('api.brochure.generateFailed') }, { status: 500 })
  }
}
