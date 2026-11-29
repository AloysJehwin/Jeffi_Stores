'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth/jwt'
import { revokeAllForPrincipal, revokeSession } from '@/lib/auth/auth-sessions'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { controllerLoginUrl } from '@/lib/auth/controller-access'
import { getHost } from '@/lib/tenancy/get-host'

export async function controllerLogoutAction() {
  const jar = await cookies()
  const name = await adminCookieName()
  const sid = jar.get(name)?.value
  if (sid) {
    try {
      const p = (await verifyToken(sid)) as { adminId?: string; sid?: string } | null
      if (p?.adminId) await revokeAllForPrincipal('admin', p.adminId)
      else if (p?.sid) await revokeSession(p.sid)
    } catch {
      /* best-effort revoke */
    }
  }
  jar.delete(name)
  redirect(controllerLoginUrl(await getHost(), '/'))
}
