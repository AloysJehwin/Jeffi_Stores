import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { uploadStoreLogo } from '@/lib/shared/s3'
import { invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { fetchImageBytes } from '@/lib/meta-ads/creative'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    let buffer: Buffer
    // JSON { imageUrl }: a gallery or AI image, fetched only from our own storage.
    if ((request.headers.get('content-type') || '').includes('application/json')) {
      const body = await request.json().catch(() => ({}))
      if (typeof body.imageUrl !== 'string') {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.siteControls.imageUrlRequired') }, { status: 400 })
      }
      try {
        buffer = await fetchImageBytes(body.imageUrl)
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 400 })
      }
      if (buffer.length > 5 * 1024 * 1024) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.siteControls.fileTooLarge') }, { status: 400 })
      }
    } else {
      const formData = await request.formData()
      const file = formData.get('file') as File | null
      if (!file) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.common.noFile') }, { status: 400 })
      }

      const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
      if (!allowed.includes(file.type)) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.siteControls.unsupportedImage') }, { status: 400 })
      }
      if (file.size > 5 * 1024 * 1024) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.siteControls.fileTooLarge') }, { status: 400 })
      }
      buffer = Buffer.from(await file.arrayBuffer())
    }

    const { url } = await uploadStoreLogo(buffer)

    // Persist to site_settings so all consumers pick it up.
    await query(
      `INSERT INTO site_settings (key, value, updated_at)
       VALUES ('business_logo_url', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [url]
    )
    invalidateSiteControlsCache()

    return NextResponse.json({ url })
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteControls.logoUploadFailed') }, { status: 500 })
  }
}
