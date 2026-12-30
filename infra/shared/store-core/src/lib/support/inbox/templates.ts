import 'server-only'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import type { TemplateOption } from '../inbox-types'
import { InboxError } from './errors'
import type { WaProviderName } from './common'
import { resilientFetch } from '@jeffi/resilience'

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')

export interface InboxTemplates {
  provider: WaProviderName | null
  templates: TemplateOption[]
}

/** The WhatsApp templates this store can send from a chat on that audience's number, with their approval state (messaging-service). */
export async function listInboxTemplates(audience: 'customer' | 'ecom' | 'inbox' = 'customer'): Promise<InboxTemplates> {
  const tenant = await messagingTenant()
  let res: Response
  try {
    res = await resilientFetch('messaging', `${MESSAGING_URL}/wa/inbox-templates?audience=${audience}`, {
      headers: { authorization: `Bearer ${serviceToken(tenant.tenantId, tenant.slug)}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    throw new InboxError('Templates are unavailable right now. Try again in a moment.', 503)
  }
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new InboxError(data?.message || data?.error || 'Templates are unavailable right now. Try again in a moment.', res.status >= 500 ? 503 : 502)
  return { provider: data.provider ?? null, templates: Array.isArray(data.templates) ? data.templates : [] }
}
