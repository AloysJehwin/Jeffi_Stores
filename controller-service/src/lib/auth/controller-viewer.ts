import 'server-only'
import { controllerPageScope } from '@/lib/controller-auth/page'

export interface ControllerViewer {
  email: string
  name: string
}

/** The member on controller.<root> whose role opens Overview, or null. Pages that read platform data gate on this;
 *  middleware and the layout make the same check first. */
export async function controllerViewer(): Promise<ControllerViewer | null> {
  const s = await controllerPageScope('overview:read')
  return s ? { email: s.email, name: s.name || s.email } : null
}
