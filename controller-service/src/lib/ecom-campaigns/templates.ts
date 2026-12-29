import { resilientFetch } from '@jeffi/resilience'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { activeWhatsAppProvider, approvedOnProvider } from '@/lib/messaging/wa-provider'
import type { Locale } from '@jeffi/i18n'
import { approvedLanguages } from './language'
import { pool } from './suppression'

// WhatsApp and SMS templates a campaign step can use: the messaging library, else the shared DB when
// messaging-service is not running (locally). WhatsApp ones must be approved on the provider that sends.
// every=1: also those the controller keeps from the stores.

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')
const PLATFORM_TENANT = '00000000-0000-0000-0000-000000000000'

export interface CampaignTemplate {
  slug: string
  name: string
  category: string | null
  body: string
  /** The numbered {{n}} slots the step fills. */
  slots: string[]
  approved: boolean
  hasButton: boolean
  /** WhatsApp: the languages besides English it is approved in. */
  languages: Locale[]
}

type Row = Record<string, any>

async function fromService(channel: 'whatsapp' | 'sms'): Promise<Row[] | null> {
  try {
    const { tenantId, slug } = await messagingTenant()
    const r = await resilientFetch('messaging', `${MESSAGING_URL}/v2/templates?channel=${channel}&with_body=1&every=1`, {
      headers: { authorization: `Bearer ${serviceToken(tenantId, slug)}` },
      cache: 'no-store',
    })
    return r.ok ? ((await r.json()).items ?? []) : null
  } catch {
    return null
  }
}

async function fromDb(channel: 'whatsapp' | 'sms'): Promise<Row[]> {
  const r = await pool().query(
    `SELECT f.slug, f.name, f.category, t.status, v.provider_ref, v.approval_status, v.aws_ref, v.aws_approval_status, ver.body, ver.blocks
       FROM template t JOIN template_family f ON f.id = t.family_id
       LEFT JOIN template_variant v ON v.id = t.current_variant_id LEFT JOIN template_version ver ON ver.id = v.current_version_id
      WHERE t.channel = $1 AND f.tenant_id = $2 AND f.space = 'store' AND NOT f.flagship_only`,
    [channel, PLATFORM_TENANT]
  )
  return r.rows
}

export const templateSlots = (body: string): string[] =>
  [...new Set([...(body || '').matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)].map(m => m[1]))].sort((a, b) => Number(a) - Number(b))

const hasUrlButton = (blocks: any): boolean => {
  const buttons = blocks?.buttons ?? blocks?.actions ?? []
  return Array.isArray(buttons) && buttons.some((b: any) => String(b?.type ?? '').toLowerCase().includes('url'))
}

export async function listTemplates(channel: 'whatsapp' | 'sms'): Promise<CampaignTemplate[]> {
  const rows = (await fromService(channel)) ?? (await fromDb(channel).catch(() => []))
  const provider = channel === 'whatsapp' ? await activeWhatsAppProvider() : null
  const languages = provider ? await approvedLanguages().catch(() => null) : null
  return rows
    .filter(t => t.status !== 'archived' && t.slug)
    .map(t => ({
      slug: t.slug,
      name: t.name || t.slug,
      category: t.category ?? null,
      body: t.body ?? '',
      slots: templateSlots(t.body ?? ''),
      approved: provider ? approvedOnProvider(t, provider) : true,
      hasButton: hasUrlButton(t.blocks) || /_action$/.test(t.slug),
      languages: languages?.get(t.slug) ?? [],
    }))
    .sort((a, b) => Number(b.approved) - Number(a.approved) || a.name.localeCompare(b.name))
}

/** The template by slug, or null when the library has no such one. */
export async function findTemplate(channel: 'whatsapp' | 'sms', slug: string): Promise<CampaignTemplate | null> {
  return (await listTemplates(channel)).find(t => t.slug === slug) ?? null
}
