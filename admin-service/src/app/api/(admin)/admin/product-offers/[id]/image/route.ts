import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { uploadGalleryMedia } from '@/lib/shared/s3'
import { actorOf, lockedByOther } from '@/lib/admin/draft-locks'

export const dynamic = 'force-dynamic'

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const MAX = 5 * 1024 * 1024
const BLURHASH_FOR = { image_url: 'blurhash', image_url_mobile: 'blurhash_mobile', image_url_card: 'blurhash_card' } as const
const imageField = (v: unknown): keyof typeof BLURHASH_FOR =>
  v === 'image_url_mobile' || v === 'image_url_card' ? v : 'image_url'

// POST /api/admin/product-offers/[id]/image — upload an offer card image.
// FormData: file, plus optional field=image_url|image_url_mobile|image_url_card (default image_url).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'coupons:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const offer = await queryOne<{ id: string }>(`SELECT id FROM product_offers WHERE id = $1`, [id])
    if (!offer) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.productOffers.notFound') }, { status: 404 })
    }
    const locked = await lockedByOther(actorOf(admin), 'offer', id)
    if (locked) return locked

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const field = imageField(formData.get('field'))
    if (!file) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.noFile') }, { status: 400 })
    }
    if (!ALLOWED.includes(file.type)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.productOffers.unsupportedImage') }, { status: 400 })
    }
    if (file.size > MAX) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.productOffers.imageTooLarge') }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const { url, blurhash } = await uploadGalleryMedia(buffer, file.name, file.type)
    const hashField = BLURHASH_FOR[field]

    await query(`UPDATE product_offers SET ${field} = $1, ${hashField} = $2, updated_at = NOW() WHERE id = $3`, [
      url,
      blurhash,
      id,
    ])
    return NextResponse.json({ url, field, blurhash })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.productOffers.uploadFailed') }, { status: 500 })
  }
}
