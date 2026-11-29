'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { controllerLoginUrl } from '@/lib/auth/controller-access'
import { revokeControllerSession } from '@/lib/controller-auth/sessions'
import { CONTROLLER_SID } from '@/lib/controller-auth/gate'

export async function controllerLogoutAction() {
  const jar = await cookies()
  const sid = jar.get(CONTROLLER_SID)?.value
  // Only this controller session; other devices stay signed in (My profile signs out everywhere).
  if (sid) await revokeControllerSession(sid).catch(() => {})
  jar.delete(CONTROLLER_SID)
  redirect(controllerLoginUrl('/'))
}
