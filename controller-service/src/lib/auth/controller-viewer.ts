import 'server-only'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { controllerRefusal } from '@/lib/auth/controller-access'

export interface ControllerViewer {
  email: string
  name: string
}

/** The operator on controller.<root>, or null when controllerRefusal turns the session away. Pages that read
 *  platform data gate on this; middleware and the layout make the same check first. */
export async function controllerViewer(): Promise<ControllerViewer | null> {
  const s = await getAdminSession()
  if (!s?.email || controllerRefusal({ email: s.email, role: s.role, tenantId: s.tenantId })) return null
  const name = s.displayName || [s.first_name, s.last_name].filter(Boolean).join(' ') || s.email
  return { email: s.email, name }
}
