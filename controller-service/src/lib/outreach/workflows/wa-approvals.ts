import { FALLBACK_AUDIENCE, PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'
import { activeWhatsAppProvider } from '@/lib/messaging/wa-provider'
import { outreachPool } from '../db'
import type { WaApprovals, WaNumber, WaProvider } from './approval-checks'

// What approval-checks.ts needs, from the rows messaging-service sends by (send.ts): the platform's active WhatsApp senders,
// the library's refs and categories, and the Meta copies when a number is on Meta.

type Row = Record<string, any>
const PROVIDERS: readonly unknown[] = ['twilio', 'aws', 'meta']
const isProvider = (v: unknown): v is WaProvider => PROVIDERS.includes(v)
const upper = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : null)
const lastFour = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length >= 4 ? d.slice(-4) : null
}

async function metaCopies(): Promise<Map<string, { approved: boolean; category: string | null }>> {
  const r = await outreachPool().query(`SELECT slug, status, category, ref FROM wa_meta_templates WHERE locale = $1`, ['en'])
  return new Map((r.rows as Row[]).filter(m => typeof m?.slug === 'string').map(m => [m.slug, { approved: m.status === 'approved' && !!m.ref, category: upper(m.category) }]))
}

/** `rows`: the WhatsApp library rows the options route read. Undefined when a read fails: the editor then skips the check. */
export async function waApprovals(rows: Row[]): Promise<WaApprovals | undefined> {
  try {
    const r = await outreachPool().query(
      `SELECT audience, provider, sender FROM tenant_messaging_senders WHERE tenant_id = $1::uuid AND channel = 'whatsapp' AND status = 'active'`,
      [PLATFORM_TENANT_ID]
    )
    const own = new Map<string, WaNumber>()
    for (const s of r.rows as Row[]) if (typeof s?.audience === 'string' && isProvider(s.provider)) own.set(s.audience, { audience: s.audience, provider: s.provider, last4: lastFour(s.sender) })
    // Neither its own row nor one to borrow: the platform's default number, on the provider the policy picks.
    const fallback: WaNumber = { audience: null, provider: await activeWhatsAppProvider(), last4: null }
    const numberOf = (a: 'customer' | 'ecom') => own.get(a) ?? own.get(FALLBACK_AUDIENCE[a]) ?? fallback
    const team = own.get('team')
    const numbers: WaApprovals['numbers'] = { customer: numberOf('customer'), ecom: numberOf('ecom'), ...(team ? { team } : {}) }
    const meta = Object.values(numbers).some(n => n?.provider === 'meta') ? await metaCopies() : new Map<string, { approved: boolean; category: string | null }>()
    const templates: WaApprovals['templates'] = {}
    for (const t of rows) {
      if (typeof t?.slug !== 'string' || t.status === 'archived') continue
      const m = meta.get(t.slug)
      templates[t.slug] = { twilio: !!t.provider_ref, aws: !!t.aws_ref, meta: !!m?.approved, category: upper(t.meta_category), ...(m?.category ? { metaCategory: m.category } : {}) }
    }
    return { numbers, templates }
  } catch {
    return undefined
  }
}
