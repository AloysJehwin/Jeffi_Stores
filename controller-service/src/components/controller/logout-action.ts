'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { revokeSession } from '@/lib/auth/auth-sessions'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { controllerLoginUrl } from '@/lib/auth/controller-access'

export async function controllerLogoutAction() {
  const jar = await cookies()
  const name = await adminCookieName()
  const sid = jar.get(name)?.value
  // Only the controller session: the admin panel keeps its own.
  if (sid) await revokeSession(sid).catch(() => {})
  jar.delete(name)
  redirect(controllerLoginUrl('/'))
}
