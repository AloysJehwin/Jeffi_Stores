import 'server-only'
import { headers } from 'next/headers'
import { controllerPageScope } from '@/lib/controller-auth/page'
import { isControllerHost } from '@/lib/tenancy/admin-host'

// Request-free twin of the outreach API's guard (controller host + a member holding outreach:read), for the
// outreach.contacts entity that the shared /api/admin/{filters,export} routes serve.

export class OutreachAccessError extends Error {
  constructor(public reason: string) {
    super('Outreach contacts are only available on the controller')
  }
}

export async function outreachRefusal(): Promise<string | null> {
  const h = await headers()
  if (!isControllerHost(h.get('x-forwarded-host') ?? h.get('host') ?? '')) return 'host'
  return (await controllerPageScope('outreach:read')) ? null : 'scope'
}

export async function assertOutreachAccess(): Promise<void> {
  const reason = await outreachRefusal()
  if (reason) throw new OutreachAccessError(reason)
}
