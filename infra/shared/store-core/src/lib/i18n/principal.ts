// Who is asking, for their language preference only: read from their own session cookie, never from client input.
import type { IntlApp } from './surfaces'
import type { LocalePrincipal } from './preference'

async function sessionPrincipal(app: IntlApp): Promise<LocalePrincipal | null> {
  const { cookies, headers } = await import('next/headers')
  const jar = await cookies()
  if (app === 'storefront' || app === 'business') {
    const sid = jar.get(app === 'business' ? 'business_sid' : 'user_sid')?.value
    if (!sid) return null
    const [{ resolveSession }, { ambientSessionSignals }] = await Promise.all([
      import('@/lib/auth/auth-sessions'),
      import('@/lib/auth/session-signals-request'),
    ])
    const session = await resolveSession(sid, await ambientSessionSignals(), { touch: false })
    const kind = app === 'business' ? 'business' : 'customer'
    return session?.principalType === kind ? { type: 'customer', id: session.principalId } : null
  }
  if (app === 'controller') {
    const h = await headers()
    if ((h.get('x-forwarded-host') ?? h.get('host') ?? '').startsWith('ecom.')) {
      const [{ resolveOwnerSession, OWNER_COOKIE }, { ambientSessionSignals }] = await Promise.all([
        import('@/lib/auth/owner-session'),
        import('@/lib/auth/session-signals-request'),
      ])
      const owner = await resolveOwnerSession(jar.get(OWNER_COOKIE)?.value, await ambientSessionSignals())
      return owner ? { type: 'owner', id: owner.id } : null
    }
  }
  if (app === 'admin' || app === 'controller') {
    const { getAdminSession } = await import('@/lib/auth/admin-auth')
    const session = await getAdminSession()
    if (!session?.adminId) return null
    return { type: session.controller ? 'controller' : 'admin', id: session.adminId }
  }
  return null
}

export async function currentPrincipal(app: IntlApp): Promise<LocalePrincipal | null> {
  try {
    return await sessionPrincipal(app)
  } catch {
    return null
  }
}
