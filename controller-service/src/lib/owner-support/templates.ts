import 'server-only'
import { resilientFetch } from '@jeffi/resilience'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import type { TemplateOption } from '@/lib/support/inbox-types'
import { captureMode } from '@controller/lib/outreach/whatsapp'
import { sendTemplate as sendTeamTemplate, type Author, type TemplateSend } from '@controller/lib/team-whatsapp/deliver'
import { phoneOf, recordConsent } from '@controller/lib/team-whatsapp/store'
import { ownerMessage, teamMessage, type ReplyCode } from './reply'
import { addTeamMessage, CAPTURE_PROVIDER, getConversationRow, markAwaitingOwner, setMessageStatus, TEMPLATE_PROVIDER } from './store'
import { asksConsent, type PersonDetail, type PersonMessage, type WaNumber } from './inbox-types'
import type { OwnerMessage } from './types'

// WhatsApp templates in Support: the approved ones of the number a message leaves from (messaging-service), checked
// and filled here, sent through the shared helper. Outside production (captureMode) nothing leaves: the message is
// stored as captured. Marketing templates need the person's agreement to marketing; header templates need a file
// Support can't attach, so they are refused.

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')

export { SUPPORT_REPLY } from './inbox-types'

export class TemplatesUnavailable extends Error {}

/** The templates of one platform number with their approval state. */
export async function listTemplates(number: WaNumber): Promise<{ provider: string | null; templates: TemplateOption[] }> {
  const tenant = await messagingTenant()
  let res: Response
  try {
    res = await resilientFetch('messaging', `${MESSAGING_URL}/wa/inbox-templates?audience=${number}`, {
      headers: { authorization: `Bearer ${serviceToken(tenant.tenantId, tenant.slug)}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    throw new TemplatesUnavailable('templates unavailable')
  }
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new TemplatesUnavailable(String(data?.error || res.status))
  return { provider: data.provider ?? null, templates: Array.isArray(data.templates) ? data.templates : [] }
}

export type TemplateCode = 'template_unavailable' | 'template_not_approved' | 'template_header' | 'template_fields' | 'marketing_consent'

export const isMarketing = (t: Pick<TemplateOption, 'category'>) => String(t.category ?? '').toUpperCase() === 'MARKETING'

const render = (body: string, vars: Record<string, string>) => body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k: string) => vars[k] ?? m)

/** Checks a template for sending and fills it: every variable, one line each, as messaging-service takes them. */
export function prepareTemplate(
  tpl: TemplateOption | undefined,
  input: Record<string, string>,
  marketing: boolean
): { ok: true; send: TemplateSend } | { ok: false; code: TemplateCode } {
  if (!tpl) return { ok: false, code: 'template_unavailable' }
  if (!tpl.approved) return { ok: false, code: 'template_not_approved' }
  if (tpl.header) return { ok: false, code: 'template_header' }
  if (isMarketing(tpl) && !marketing) return { ok: false, code: 'marketing_consent' }
  const variables: Record<string, string> = {}
  for (const key of tpl.variables) {
    const v = String(input[key] ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim()
    if (!v) return { ok: false, code: 'template_fields' }
    variables[key] = v.slice(0, 1000)
  }
  return { ok: true, send: { slug: tpl.slug, variables, text: render(tpl.body, variables) } }
}

/** A template from the ecom number into an owner conversation. */
export async function sendOwnerTemplate(
  conversationId: string,
  author: Author,
  t: TemplateSend
): Promise<{ ok: true; message: OwnerMessage } | { ok: false; code: 'not_found' | 'no_phone' }> {
  const row = await getConversationRow(conversationId)
  if (!row) return { ok: false, code: 'not_found' }
  const to = row.contact_phone ? phoneOf(String(row.contact_phone)) : null
  if (!to) return { ok: false, code: 'no_phone' }
  const stored = await addTeamMessage({ conversationId, channel: 'whatsapp', kind: 'message', body: t.text, authorId: author.id, authorName: author.name })
  if (captureMode()) return { ok: true, message: (await setMessageStatus(stored.id, 'sent', { provider: CAPTURE_PROVIDER })) ?? stored }
  try {
    const r = await sendByTemplate({ channel: 'whatsapp', slug: t.slug, to, variables: t.variables, audience: 'ecom' })
    const sent = r.status !== 'failed' && r.status !== 'skipped'
    const settled = await setMessageStatus(stored.id, sent ? 'sent' : 'failed', {
      provider: TEMPLATE_PROVIDER,
      providerMessageId: sent ? (r.providerSid ?? null) : null,
      error: sent ? null : (r.code || r.error || 'template_failed').slice(0, 300),
    })
    if (sent) await markAwaitingOwner(conversationId)
    return { ok: true, message: settled ?? stored }
  } catch (e) {
    const error = ((e as Error)?.message || 'send_failed').slice(0, 300)
    return { ok: true, message: (await setMessageStatus(stored.id, 'failed', { provider: TEMPLATE_PROVIDER, error })) ?? stored }
  }
}

export type PersonTemplateResult =
  | { ok: true; message: PersonMessage; target: { kind: 'owner' | 'team'; id: string } }
  | { ok: false; code: ReplyCode | TemplateCode }

/** A template to a person, from the number their WhatsApp replies leave from. `consent`: a member confirms a lead agreed to be written to. */
export async function sendPersonTemplate(
  p: PersonDetail,
  input: { slug: string; variables: Record<string, string>; consent?: boolean },
  author: Author
): Promise<PersonTemplateResult> {
  const wa = p.channels.find(c => c.channel === 'whatsapp')
  const agreed = !!input.consent && !!asksConsent(p)
  if (!wa?.number || (!wa.reachable && !agreed)) return { ok: false, code: wa?.refusal ?? 'no_phone' }
  const { templates } = await listTemplates(wa.number)
  const prepared = prepareTemplate(
    templates.find(t => t.slug === input.slug),
    input.variables,
    wa.marketing
  )
  if (!prepared.ok) return prepared
  if (wa.number === 'team' && p.team) {
    if (agreed) await recordConsent(p.team.id, author.id)
    const r = await sendTeamTemplate(p.team.id, author, prepared.send)
    return r.ok ? { ok: true, message: teamMessage(r.message), target: { kind: 'team', id: p.team.id } } : { ok: false, code: r.code }
  }
  if (!p.owner) return { ok: false, code: 'no_phone' }
  const r = await sendOwnerTemplate(p.owner.id, author, prepared.send)
  return r.ok ? { ok: true, message: ownerMessage(r.message), target: { kind: 'owner', id: p.owner.id } } : r
}
