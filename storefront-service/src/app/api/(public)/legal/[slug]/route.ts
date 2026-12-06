import { NextResponse } from 'next/server'
import { shopperPolicyBySlug } from '@/lib/i18n/content/site-content'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// One policy as JSON for the mobile app's /legal/[slug] screen, in the request's language (?locale= for the app).
async function get(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const policy = await shopperPolicyBySlug(slug, new URL(request.url).searchParams.get('locale'))
  if (!policy) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ policy }, { headers: { 'Cache-Control': 'private, max-age=3600', Vary: 'Accept-Language, Cookie' } })
}

export const GET = withApiErrors(get)
