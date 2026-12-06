import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { authenticateBusiness } from '@/lib/auth/jwt'
import { revokeSession, revokeVaultSessionsFor } from '@/lib/auth/auth-sessions'
import { logActivity } from '@/lib/shared/activity'
import { cookieDomainOption } from '@/lib/auth/cookie-domain'
import { withApiErrors } from '@storefront/lib/api-messages'

async function post(request: NextRequest) {
  try {
    const auth = await authenticateBusiness(request)
    if (auth?.userId) {
      logActivity({ userId: auth.userId, kind: 'logout', summary: 'Business user logged out' }).catch(() => {})
    }
    if (auth?.sid) await revokeSession(auth.sid)
    if (auth?.userId) await revokeVaultSessionsFor('business', auth.userId).catch(() => {})

    const cookieStore = await cookies()
    const baseOpts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      maxAge: 0,
      path: '/',
    }
    const cookieDomain = cookieDomainOption(request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
    cookieStore.set('business_sid', '', baseOpts)
    cookieStore.set('business_sid', '', { ...baseOpts, ...cookieDomain })
    cookieStore.set('session_id', '', baseOpts)
    cookieStore.set('session_id', '', { ...baseOpts, ...cookieDomain })

    const res = NextResponse.json({ message: 'Logged out successfully' })
    const flags = `Path=/; Max-Age=0; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
    res.headers.append('Set-Cookie', `business_sid=; ${flags}`)
    if (process.env.NODE_ENV === 'production') {
      res.headers.append('Set-Cookie', `business_sid=; Domain=.jeffistores.in; ${flags}`)
    }
    return res
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: 'Logout failed' }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
