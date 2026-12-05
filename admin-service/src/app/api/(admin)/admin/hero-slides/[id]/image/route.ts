import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { uploadGalleryMedia } from '@/lib/shared/s3'
import { applyDraftPatch, getEditableHomepage, homepageLockFrom, withHomepageDraft, homepageDraftIdFrom, homepageDraftOr, noHomepageDraft } from '@/lib/catalog/homepage-draft'
import { actorOf, lockedByOther } from '@/lib/admin/draft-locks'

export const dynamic = 'force-dynamic'

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const MAX = 5 * 1024 * 1024

// POST /api/admin/hero-slides/[id]/image — upload a slide banner image onto the draft slide.
// FormData: file, plus optional field=image_url|image_url_mobile (default image_url).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    // Refuse before spending on the image when another admin holds the draft.
    const draftId = homepageDraftIdFrom(request)
    if (!draftId) return noHomepageDraft()
    const held = await lockedByOther(actorOf(admin), 'homepage', draftId)
    if (held) return held
    const { heroSlides } = await getEditableHomepage(draftId)
    if (!heroSlides.some(s => s.id === id)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.heroSlides.slideNotFound') }, { status: 404 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const field = (formData.get('field') as string) === 'image_url_mobile' ? 'image_url_mobile' : 'image_url'
    if (!file) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.noFile') }, { status: 400 })
    }
    if (!ALLOWED.includes(file.type)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.heroSlides.unsupportedType') }, { status: 400 })
    }
    if (file.size > MAX) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.heroSlides.tooLarge') }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const { url, blurhash } = await uploadGalleryMedia(buffer, file.name, file.type)
    const hashField = field === 'image_url_mobile' ? 'blurhash_mobile' : 'blurhash'

    const saved = await withHomepageDraft(draftId, admin.adminId, draft => {
      const slide = draft.heroSlides.find(s => s.id === id)
      if (slide) applyDraftPatch(slide, { [field]: url, [hashField]: blurhash ?? null })
      return !!slide
    }, homepageLockFrom(admin, request)).catch(homepageDraftOr)
    if (saved instanceof NextResponse) return saved
    if (!saved) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.heroSlides.slideNotFound') }, { status: 404 })
    }
    return NextResponse.json({ url, field, blurhash })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.heroSlides.uploadFailed') }, { status: 500 })
  }
}
