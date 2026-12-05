import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { enrollTotpAtSignIn } from '@/lib/auth/admin-login'

// Confirms the authenticator app set up during sign-in: {ticket, secret, code} → the session and recovery codes.
export async function POST(request: Request) {
  try {
    return await enrollTotpAtSignIn(request, await request.json().catch(() => ({})))
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
