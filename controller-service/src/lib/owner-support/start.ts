import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { isSuppressed } from '@controller/lib/outreach/suppress'
import { sendTemplate as sendTeamTemplate, type Author } from '@controller/lib/team-whatsapp/deliver'
import { blockOf, hasTeamNumber, phoneOf, recordConsent, updateConversation as updateTeamConversation, upsertConversation } from '@controller/lib/team-whatsapp/store'
import { anchorsFor } from './inbox'
import { ownerMessage, teamMessage, type ReplyCode } from './reply'
import { postTeamMessage } from './service'
import { findOwnerByPhone, openConversation } from './store'
import { listTemplates, prepareTemplate, sendOwnerTemplate, type TemplateCode } from './templates'
import type { PersonMessage, StartTarget } from './inbox-types'

// New conversation: Support writes first to a known owner or lead, or to a typed number a member confirms agreed to
// be written to (kept on the chat with who and when). WhatsApp starts with an approved template (owners from the ecom
// number, everyone else from the Team number), email with a subject and text. The checks run before anything is
// written; a send that fails after them stays in the chat as a failed message, to retry.

const pool = () => controlPlanePool()
type Row = Record<string, any>

const like = (q: string) => `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`
const last10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10)

/** Owners (name, email, store, KYC mobile) and leads (business, owner name, phone) matching `q`, eight of each. */
export async function searchStartTargets(q: string): Promise<StartTarget[]> {
  const t = q.trim().slice(0, 120)
  if (t.length < 2) return []
  const args: unknown[] = [like(t)]
  const digits = t.replace(/\D/g, '')
  const byPhone = digits.length >= 3
  if (byPhone) args.push(`%${digits}%`)
  const [owners, leads, hasNumber] = await Promise.all([
    pool().query(
      `SELECT o.id, o.name, o.email, k.mobile, tn.display_name AS tenant_name
         FROM owners o
         LEFT JOIN LATERAL (SELECT kk.mobile, kk.tenant_id FROM tenant_kyc kk WHERE kk.owner_id = o.id ORDER BY kk.updated_at DESC LIMIT 1) k ON true
         LEFT JOIN tenants tn ON tn.id = k.tenant_id
        WHERE o.name ILIKE $1 OR o.email ILIKE $1 OR tn.display_name ILIKE $1 OR tn.slug ILIKE $1${byPhone ? ` OR regexp_replace(COALESCE(k.mobile, ''), '\\D', '', 'g') LIKE $2` : ''}
        ORDER BY o.name NULLS LAST, o.email
        LIMIT 8`,
      args
    ),
    pool().query(
      `SELECT oc.id, oc.business_name, oc.owner_name, oc.phone, oc.status AS contact_status, oc.consent_whatsapp_at, oc.opted_out_at,
              EXISTS (SELECT 1 FROM outreach_suppressions s WHERE s.phone = oc.phone) AS suppressed,
              tc.last_inbound_at, tc.consent_at
         FROM outreach_contacts oc
         LEFT JOIN team_wa_conversations tc ON tc.phone = oc.phone
        WHERE oc.business_name ILIKE $1 OR oc.owner_name ILIKE $1${byPhone ? ` OR oc.phone LIKE $2` : ''}
        ORDER BY oc.business_name NULLS LAST
        LIMIT 8`,
      args
    ),
    hasTeamNumber(),
  ])
  const anchors = await anchorsFor([...owners.rows.map((o: Row) => `o:${o.id}`), ...leads.rows.map((l: Row) => `p:${last10(l.phone)}`)])
  return [
    ...owners.rows.map((o: Row): StartTarget => {
      const phone = o.mobile ? phoneOf(String(o.mobile)) : null
      return {
        kind: 'owner',
        id: o.id,
        name: o.name ?? null,
        store: o.tenant_name ?? null,
        phone,
        email: o.email ?? null,
        existingId: anchors.get(`o:${o.id}`) ?? null,
        whatsapp: { number: 'ecom', refusal: phone ? null : 'no_phone', marketing: false },
      }
    }),
    ...leads.rows.map(
      (l: Row): StartTarget => ({
        kind: 'lead',
        id: l.id,
        name: l.owner_name || l.business_name || null,
        store: l.business_name ?? null,
        phone: l.phone ?? null,
        email: null,
        existingId: anchors.get(`p:${last10(l.phone)}`) ?? null,
        whatsapp: { number: 'team', refusal: blockOf({ ...l, contact_id: l.id }, hasNumber), marketing: !!l.consent_whatsapp_at },
      })
    ),
  ]
}

export interface TemplateInput {
  slug: string
  variables: Record<string, string>
}

export type StartTo = { kind: 'owner'; id: string } | { kind: 'lead'; id: string; consent?: true } | { kind: 'phone'; phone: string; name: string | null; consent: true }

export type StartInput =
  | { to: { kind: 'owner'; id: string }; channel: 'email'; subject: string; body: string }
  | { to: StartTo; channel: 'whatsapp'; template: TemplateInput }

export type StartCode = ReplyCode | TemplateCode | 'bad_phone'

export type StartResult =
  | { ok: true; id: string; kind: 'owner' | 'team'; message: PersonMessage; consentRecorded: boolean }
  | { ok: false; code: StartCode }

async function ownerById(id: string): Promise<Row | null> {
  const r = await pool().query(
    `SELECT o.id, o.name, o.email, k.mobile, k.tenant_id
       FROM owners o
       LEFT JOIN LATERAL (SELECT mobile, tenant_id FROM tenant_kyc WHERE owner_id = o.id ORDER BY updated_at DESC LIMIT 1) k ON true
      WHERE o.id = $1`,
    [id]
  )
  return r.rows[0] ?? null
}

async function lead(by: { id: string } | { phone: string }): Promise<Row | null> {
  const r = await pool().query(
    `SELECT oc.id, oc.phone, COALESCE(oc.owner_name, oc.business_name) AS name, oc.status AS contact_status, oc.consent_whatsapp_at, oc.opted_out_at,
            EXISTS (SELECT 1 FROM outreach_suppressions s WHERE s.phone = oc.phone) AS suppressed,
            tc.last_inbound_at, tc.consent_at
       FROM outreach_contacts oc
       LEFT JOIN team_wa_conversations tc ON tc.phone = oc.phone
      WHERE ${'id' in by ? 'oc.id = $1' : 'oc.phone = $1'}
      ORDER BY oc.updated_at DESC NULLS LAST
      LIMIT 1`,
    ['id' in by ? by.id : by.phone]
  )
  return r.rows[0] ?? null
}

async function chatConsent(phone: string): Promise<boolean> {
  const r = await pool().query(`SELECT last_inbound_at, consent_at FROM team_wa_conversations WHERE phone = $1`, [phone])
  return !!(r.rows[0]?.last_inbound_at || r.rows[0]?.consent_at)
}

async function startOwnerEmail(ownerId: string, subject: string, body: string, author: Author): Promise<StartResult> {
  const o = await ownerById(ownerId)
  if (!o) return { ok: false, code: 'not_found' }
  if (!o.email) return { ok: false, code: 'no_email' }
  const row = await openConversation({ ownerId: o.id, tenantId: o.tenant_id ?? null, channel: 'email', contactName: o.name ?? null, contactEmail: o.email, subject })
  const r = await postTeamMessage({ conversationId: String(row.id), channel: 'email', kind: 'message', body, authorId: author.id, authorName: author.name, subject })
  return r ? { ok: true, id: String(row.id), kind: 'owner', message: ownerMessage(r.message), consentRecorded: false } : { ok: false, code: 'not_found' }
}

async function startOwnerWhatsApp(ownerId: string, template: TemplateInput, author: Author, typedPhone: string | null): Promise<StartResult> {
  const o = await ownerById(ownerId)
  if (!o) return { ok: false, code: 'not_found' }
  const phone = typedPhone ?? (o.mobile ? phoneOf(String(o.mobile)) : null)
  if (!phone) return { ok: false, code: 'no_phone' }
  const { templates } = await listTemplates('ecom')
  // Owners have no marketing agreement on record: utility templates only.
  const prepared = prepareTemplate(
    templates.find(t => t.slug === template.slug),
    template.variables,
    false
  )
  if (!prepared.ok) return prepared
  const row = await openConversation({ ownerId: o.id, tenantId: o.tenant_id ?? null, channel: 'whatsapp', contactName: o.name ?? null, contactPhone: phone })
  const r = await sendOwnerTemplate(String(row.id), author, prepared.send)
  return r.ok ? { ok: true, id: String(row.id), kind: 'owner', message: ownerMessage(r.message), consentRecorded: false } : r
}

/** A lead or a typed number from the Team number; `confirmed`: a member confirms they agreed to be written to. */
async function startTeam(phone: string, contact: Row | null, name: string | null, template: TemplateInput, author: Author, confirmed: boolean): Promise<StartResult> {
  if (!(await hasTeamNumber())) return { ok: false, code: 'no_number' }
  if (contact?.opted_out_at || contact?.contact_status === 'opted_out') return { ok: false, code: 'opted_out' }
  if (contact?.suppressed || contact?.contact_status === 'suppressed' || (await isSuppressed(phone))) return { ok: false, code: 'suppressed' }
  if (contact && !contact.consent_whatsapp_at && !confirmed && !(await chatConsent(phone))) return { ok: false, code: 'no_consent' }
  const { templates } = await listTemplates('team')
  const prepared = prepareTemplate(
    templates.find(t => t.slug === template.slug),
    template.variables,
    !!contact?.consent_whatsapp_at
  )
  if (!prepared.ok) return prepared
  const row = await upsertConversation({ phone, contact: contact ? { id: String(contact.id), name: contact.name ?? null } : null, profileName: name })
  // Writing first reopens a resolved chat, so it shows under Open again.
  if (row.status === 'resolved') await updateTeamConversation(String(row.id), { status: 'open' })
  if (confirmed) await recordConsent(String(row.id), author.id)
  const r = await sendTeamTemplate(String(row.id), author, prepared.send)
  return r.ok ? { ok: true, id: String(row.id), kind: 'team', message: teamMessage(r.message), consentRecorded: confirmed } : { ok: false, code: r.code }
}

export async function startConversation(i: StartInput, author: Author): Promise<StartResult> {
  if (i.channel === 'email') return startOwnerEmail(i.to.id, i.subject, i.body, author)
  if (i.to.kind === 'owner') return startOwnerWhatsApp(i.to.id, i.template, author, null)
  if (i.to.kind === 'lead') {
    const c = await lead({ id: i.to.id })
    const phone = c?.phone ? phoneOf(String(c.phone)) : null
    if (!c) return { ok: false, code: 'not_found' }
    if (!phone) return { ok: false, code: 'no_phone' }
    return startTeam(phone, c, null, i.template, author, !!i.to.consent)
  }
  const phone = phoneOf(i.to.phone)
  if (!phone) return { ok: false, code: 'bad_phone' }
  const owner = await findOwnerByPhone(phone)
  if (owner) return startOwnerWhatsApp(owner.ownerId, i.template, author, phone)
  return startTeam(phone, await lead({ phone }), i.to.name, i.template, author, true)
}
