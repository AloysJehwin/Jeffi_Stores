import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { socialCompletePOST } from '@/lib/auth/social/routes'
import { authMessage } from '@storefront/lib/auth-messages'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const res = await socialCompletePOST(request)
  if (res.ok) return res
  const body = await res.json()
  const t = await getTranslations('auth')
  return NextResponse.json({ ...body, error: authMessage(body.error, t) }, { status: res.status, headers: res.headers })
}
