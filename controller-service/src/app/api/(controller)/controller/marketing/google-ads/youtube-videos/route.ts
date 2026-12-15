import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { videosForAds } from '@/lib/google-ads/youtube-videos'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The YouTube uploads of the channel ecom connected on Social, for picking a video ad.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await videosForAds(ECOM_SOCIAL_OWNER))
  } catch (e) {
    console.error('[ecom-ads] youtube videos', e)
    return NextResponse.json({ error: 'Could not load the YouTube videos.' }, { status: 500 })
  }
}
