import { createHmac } from 'node:crypto'
import { billingTenantId, getCurrentTenant, resolveTenant, FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { activeWhatsAppProvider, approvedOnProvider } from './wa-provider'
import { resilientFetch } from '@jeffi/resilience'

// Server-side access to the messaging-templates library (messaging-service). Jeffi Stores is a tenant like any
// store: on the platform hosts it speaks as the flagship tenant (whose templates ARE the standard library).

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')
export type Channel = 'email' | 'sms' | 'whatsapp'

/** The tenant a platform-side call acts for: the store on a store host, Jeffi Stores on the platform hosts. Throws when a store can't be resolved (never the flagship by default). */
export async function messagingTenant(): Promise<{ tenantId: string; slug: string }> {
  const t = await resolveTenant()
  if (t) return { tenantId: t.tenantId, slug: t.slug }
  const tenantId = await billingTenantId()
  return { tenantId, slug: getCurrentTenant()?.slug ?? (tenantId === FLAGSHIP_TENANT_ID ? 'platform' : tenantId) }
}

// senderTenant: a send as the platform that goes out from that store's numbers. Internal only: it never reaches the
// public API's request body.
export function serviceToken(tenantId: string, tenantSlug: string, senderTenant?: string): string {
  const secret = process.env.SERVICE_AUTH_SECRET
  if (!secret) throw new Error('SERVICE_AUTH_SECRET is not set')
  const payload = JSON.stringify({ service: 'platform', internal: true, tenantId, tenantSlug, ...(senderTenant ? { senderTenant } : {}), exp: Math.floor(Date.now() / 1000) + 60 })
  const sig = createHmac('sha256', secret).update(payload).digest()
  return `${Buffer.from(payload).toString('base64url')}.${sig.toString('base64url')}`
}

export interface LibraryTemplate {
  id: string
  slug: string
  name: string
  channel: Channel
  category: string | null
  subject: string | null
  preheader: string | null
  body: string
  blocks: any
  blocks_format: string | null
  variables: string[]
  /** Twilio's live content SID and approval; the AWS pair is below. */
  provider_ref: string | null
  approval_status: string | null
  aws_ref: string | null
  aws_approval_status: string | null
  media_type: string | null
  /** Email: 'none' = send the HTML as written, without the store layout. */
  layout: 'store' | 'none'
  /** The language of the variant returned, and its India DLT template id, header and route (SMS). */
  locale?: string | null
  dlt_template_id?: string | null
  dlt_header?: string | null
  dlt_route?: string | null
}

const cache = new Map<string, { at: number; t: LibraryTemplate | null }>()
const TTL = 60_000

/** The tenant's copy of a template, else the standard one. Cached 60 s per tenant. */
export async function getLibraryTemplate(channel: Channel, slug: string, locale?: string): Promise<LibraryTemplate | null> {
  const { tenantId, slug: tenantSlug } = await messagingTenant()
  const key = `${tenantId}|${channel}|${slug}|${locale ?? ''}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.t
  let t: LibraryTemplate | null = null
  try {
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : ''
    const r = await resilientFetch('messaging', `${MESSAGING_URL}/v2/templates/${channel}/${encodeURIComponent(slug)}${query}`, {
      headers: { authorization: `Bearer ${serviceToken(tenantId, tenantSlug)}` },
      cache: 'no-store',
    })
    if (r.ok) {
      const a = await r.json()
      const v = a.current_version ?? {}
      t = {
        id: a.id, slug: a.slug, name: a.name, channel: a.channel, category: a.category ?? null,
        subject: v.subject ?? null, preheader: v.preheader ?? null, body: v.body ?? '', blocks: v.blocks ?? null, blocks_format: v.blocks_format ?? null,
        variables: v.variables ?? [], provider_ref: a.provider_ref ?? null, approval_status: a.approval_status ?? null,
        aws_ref: a.aws_ref ?? null, aws_approval_status: a.aws_approval_status ?? null,
        media_type: a.media_type ?? null, layout: v.layout === 'none' ? 'none' : 'store',
        locale: a.locale ?? null, dlt_template_id: a.dlt_template_id ?? null,
        dlt_header: a.dlt_header ?? null, dlt_route: a.dlt_route ?? null,
      }
    }
  } catch { /* messaging-service down → caller falls back */ }
  cache.set(key, { at: Date.now(), t })
  return t
}

/** Meta has approved the template on the active provider. One that isn't goes out as free text, which Meta rejects outside the 24-hour window. */
export async function whatsappTemplateApproved(slug: string): Promise<boolean> {
  const t = await getLibraryTemplate('whatsapp', slug)
  return approvedOnProvider(t, await activeWhatsAppProvider())
}

export interface PageTemplate {
  slug: string
  name: string
  subject: string
  preheader: string
  body: string
  tags: string[]
  /** 'none': the template carries its own design, sent without the store's header and footer. */
  layout: 'store' | 'none'
}

/** The email templates offered on an admin page (tag 'page:order'), the store's copies over the standard ones. */
export async function listPageTemplates(tag: string): Promise<PageTemplate[]> {
  const { tenantId, slug: tenantSlug } = await messagingTenant()
  try {
    const r = await resilientFetch('messaging', `${MESSAGING_URL}/v2/templates?channel=email&tag=${encodeURIComponent(tag)}&with_body=1`, {
      headers: { authorization: `Bearer ${serviceToken(tenantId, tenantSlug)}` },
      cache: 'no-store',
    })
    if (!r.ok) return []
    const { items } = await r.json()
    return (items ?? [])
      .filter((i: any) => i.status !== 'archived' && i.body)
      .map((i: any) => ({
        slug: i.slug, name: i.name, subject: i.subject ?? '', preheader: i.preheader ?? '', body: i.body, tags: i.tags ?? [],
        layout: i.layout === 'none' ? 'none' : 'store',
      }))
  } catch {
    return []
  }
}
