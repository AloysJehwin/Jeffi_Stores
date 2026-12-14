import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { suggestHashtags } from '@/lib/social/hashtags'
import { ECOM_SOCIAL_ABOUT } from '@/lib/social/ideas'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.captionOrProduct') }, { status: 400 })
  }
  try {
    return NextResponse.json({ hashtags: await (admin.controller ? suggestHashtags(text, 15, ECOM_SOCIAL_ABOUT) : suggestHashtags(text)) })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: String(e?.message ?? t('api.social.suggestionFailed')) }, { status: e?.status === 403 ? 403 : 502 })
  }
}
