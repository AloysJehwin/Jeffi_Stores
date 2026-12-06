import { queryMany } from '@/lib/shared/db'
import { aiFeatureLabel, aiLedgerNote } from '@/lib/ai/feature-labels'

// What each wallet_ledger entry paid for, from the store's own usage logs. One query per source per page.
// ai_usage.cost_inr (the platform's cost) is never read: the ledger amount is what the store was charged.

export interface AiUnitPart {
  type: string
  qty: number
}

// `label` and `units` are the English text (exports, the assistant). The screen renders `feature`, `labelKey` and
// `unitParts` in the reader's language (lib/admin/wallet-entry-text.ts).
export interface WalletEntryDetail {
  kind: 'ai' | 'message' | 'email' | 'shipping' | 'note'
  label: string
  /** ai_usage.feature the label names */
  feature?: string
  /** the label is `AI: <feature>` */
  prefixed?: boolean
  /** a label that is one fixed phrase */
  labelKey?: 'aiUsage' | 'email'
  /** the label is the English spelling of this stored code (a message kind, a channel, a ledger category) */
  named?: { from: 'kind' | 'channel' | 'category'; code: string }
  unitParts?: AiUnitPart[]
  model?: string
  units?: string
  channel?: string
  status?: string | null
}

export interface DetailInput {
  id: string
  category: string | null
  entry_type: string
  external_ref: string | null
  order_ref: string | null
  awb: string | null
  note: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
export const kilo = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(n)))
export const num = (n: number) => String(Math.round(n * 10) / 10)

const UNIT_TYPES = new Set(['token_1k_in', 'token_1k_out', 'image', 'video_second', 'audio_minute', 'tts_1k_chars', 'call'])

/** The usable entries of ai_usage.units, as plain {type, qty}. */
export function aiUnitParts(units: unknown): AiUnitPart[] {
  if (!Array.isArray(units)) return []
  const out: AiUnitPart[] = []
  for (const u of units) {
    const qty = Number((u as any)?.qty)
    const type = String((u as any)?.type ?? '')
    if (Number.isFinite(qty) && qty > 0 && UNIT_TYPES.has(type)) out.push({ type, qty })
  }
  return out
}

/** ai_usage.units ([{type, qty}]) as one short line: "28.8k in · 51 out", "1 image", "8 s video". */
export function formatAiUnits(units: unknown): string {
  if (!Array.isArray(units)) return ''
  const parts: string[] = []
  for (const u of units) {
    const qty = Number((u as any)?.qty)
    if (!Number.isFinite(qty) || qty <= 0) continue
    switch ((u as any)?.type) {
      case 'token_1k_in': parts.push(`${kilo(qty * 1000)} in`); break
      case 'token_1k_out': parts.push(`${kilo(qty * 1000)} out`); break
      case 'image': parts.push(`${num(qty)} ${qty === 1 ? 'image' : 'images'}`); break
      case 'video_second': parts.push(`${num(qty)} s video`); break
      case 'audio_minute': parts.push(`${num(qty)} min audio`); break
      case 'tts_1k_chars': parts.push(`${kilo(qty * 1000)} chars`); break
      case 'call': parts.push(`${num(qty)} ${qty === 1 ? 'call' : 'calls'}`); break
    }
  }
  return parts.join(' · ')
}

const refId = (ref: string | null, prefix: string) => (ref && ref.startsWith(prefix) ? ref.slice(prefix.length) : null)

function fallback(e: DetailInput): WalletEntryDetail {
  const cat = e.category || e.entry_type
  const named = e.note ? {} : { named: { from: 'category' as const, code: cat } }
  if (cat.startsWith('shipping_')) return { kind: 'shipping', label: e.note || human(cat.replace('shipping_', 'shipping ')), ...named }
  if (cat === 'ai') {
    const feature = e.note?.match(/^AI[: ]\s*([a-z0-9_]+)$/)?.[1]
    return { kind: 'note', label: aiLedgerNote(e.note), ...(feature ? { feature, prefixed: true } : e.note ? {} : { labelKey: 'aiUsage' as const }) }
  }
  return { kind: 'note', label: e.note || human(cat), ...named }
}

// Returns a detail per entry id. A missing source row (purged log, other service's DB) falls back to the note.
export async function walletEntryDetails(entries: DetailInput[]): Promise<Map<string, WalletEntryDetail>> {
  const out = new Map<string, WalletEntryDetail>()
  for (const e of entries) out.set(e.id, fallback(e))

  const ids = (prefix: string, uuid: boolean) =>
    [...new Set(entries.map(e => refId(e.external_ref, prefix)).filter((v): v is string => !!v && (!uuid || UUID.test(v))))]
  const aiIds = ids('ai:', true)
  const sids = ids('msg:', false)
  const mailIds = ids('mail:', false)

  const [ai, msgs, mails] = await Promise.all([
    aiIds.length
      ? queryMany<{ id: string; feature: string; model: string; units: unknown; status: string }>(
          'SELECT id, feature, model, units, status FROM ai_usage WHERE id = ANY($1::uuid[])',
          [aiIds]
        ).catch(() => [])
      : [],
    sids.length
      ? queryMany<{ provider_sid: string; channel: string; kind: string | null; status: string | null; delivery_status: string | null }>(
          'SELECT provider_sid, channel, kind, status, delivery_status FROM message_logs WHERE provider_sid = ANY($1::text[])',
          [sids]
        ).catch(() => [])
      : [],
    mailIds.length
      ? queryMany<{ message_id: string; kind: string | null; template_name: string | null; status: string | null }>(
          'SELECT message_id, kind, template_name, status FROM email_logs WHERE message_id = ANY($1::text[])',
          [mailIds]
        ).catch(() => [])
      : [],
  ])
  const aiBy = new Map(ai.map(r => [r.id, r]))
  const msgBy = new Map(msgs.map(r => [r.provider_sid, r]))
  const mailBy = new Map(mails.map(r => [r.message_id, r]))

  for (const e of entries) {
    const a = aiBy.get(refId(e.external_ref, 'ai:') ?? '')
    if (a) {
      const unitParts = aiUnitParts(a.units)
      out.set(e.id, { kind: 'ai', label: aiFeatureLabel(a.feature), feature: a.feature, model: a.model || undefined, units: formatAiUnits(a.units) || undefined, ...(unitParts.length ? { unitParts } : {}), status: a.status })
      continue
    }
    const m = msgBy.get(refId(e.external_ref, 'msg:') ?? '')
    if (m) {
      out.set(e.id, { kind: 'message', channel: m.channel, label: m.kind ? human(m.kind) : human(m.channel), named: m.kind ? { from: 'kind', code: m.kind } : { from: 'channel', code: m.channel }, status: m.delivery_status || m.status })
      continue
    }
    const mail = mailBy.get(refId(e.external_ref, 'mail:') ?? '')
    if (mail) {
      const name = mail.kind || mail.template_name
      out.set(e.id, { kind: 'email', channel: 'email', label: name ? human(name) : 'Email', ...(name ? { named: { from: 'kind' as const, code: name } } : { labelKey: 'email' as const }), status: mail.status })
    }
  }
  return out
}
