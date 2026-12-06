import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { enrollPasskeyAtSignIn } from '@/lib/auth/admin-login'

export const dynamic = 'force-dynamic'

// Sets up a passkey during sign-in: {ticket} → options; {ticket, challengeId, response, name} → the session.
export async function POST(request: NextRequest) {
  try {
    return await enrollPasskeyAtSignIn(request, await request.json().catch(() => ({})))
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
