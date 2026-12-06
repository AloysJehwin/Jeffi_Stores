import { NextResponse } from 'next/server'
import { getStorePolicyBySlug } from '@/lib/legals/store-policies'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// One policy as JSON for the mobile app's /legal/[slug] screen.
async function get(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const policy = await getStorePolicyBySlug(slug)
  if (!policy) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ policy }, { headers: { 'Cache-Control': 'public, max-age=3600' } })
}

export const GET = withApiErrors(get)
