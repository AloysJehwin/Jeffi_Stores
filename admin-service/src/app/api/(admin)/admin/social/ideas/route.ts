import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { socialAbout, suggestPostIdeas } from '@/lib/social/ideas'

export const dynamic = 'force-dynamic'

// AI post ideas for the composer: captions with hashtags about a subject (a product, or an ecom service) and a brief.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 600) : ''
  const brief = typeof body?.brief === 'string' ? body.brief.trim().slice(0, 600) : ''
  try {
    const ideas = await suggestPostIdeas({ about: await socialAbout(!!admin.controller), subject, brief, count: Number(body?.count) || 3 })
    return NextResponse.json({ ideas })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: String(e?.message ?? t('api.social.suggestionFailed')) }, { status: e?.status === 403 ? 403 : 502 })
  }
}
