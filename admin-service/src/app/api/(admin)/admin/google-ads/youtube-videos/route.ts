import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { socialOwner } from '@/lib/social/owner'
import { videosForAds } from '@/lib/google-ads/youtube-videos'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The YouTube channel connected on Social posts and its uploads, for the video-ad picker.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'google_ads:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await videosForAds(await socialOwner(admin)))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not load the channel videos' }, { status: 500 })
  }
}
