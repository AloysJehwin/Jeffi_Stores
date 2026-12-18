import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'
import type { InvokeOutcome } from '../../agent/invoke'
import { SHOPPER_SMS_TEMPLATES, SHOPPER_TEMPLATES } from '../../agent/store/template-slugs'
import { noteRefusal, withRefusal } from '../../send-refusal'
import type { OutreachContact } from '../../types'
import { actorOf, callTool, errText } from './shared'
import type { NodeContext } from './types'

// Which path a template send takes. The outreach tools fill a few templates themselves (a lead's details_needed,
// callback and trial_ending; a store customer's order and cart messages); every other approved library template goes
// out with the node's {{n}} values through sendLibraryTemplate, under the same gates.

const LEAD_TEMPLATES: readonly string[] = ['details_needed', 'callback', 'trial_ending']
const isShopper = (c: Pick<OutreachContact, 'program' | 'kind'>) => c.program === 'store' || c.kind === 'shopper'

/** True when the outreach tool knows this template for this contact and fills it itself. */
export function toolFills(channel: 'whatsapp' | 'sms', slug: string, c: Pick<OutreachContact, 'program' | 'kind'>): boolean {
  if (isShopper(c)) return (channel === 'sms' ? (SHOPPER_SMS_TEMPLATES as readonly string[]) : (SHOPPER_TEMPLATES as readonly string[])).includes(slug)
  return channel === 'whatsapp' && c.kind !== 'owner' && LEAD_TEMPLATES.includes(slug)
}

const plain = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Sends one template on WhatsApp or SMS; the answer has the tools' shape so callers keep fromTool. */
export async function sendTemplate(ctx: NodeContext, channel: 'whatsapp' | 'sms', slug: string, variables: unknown, buttonUrl?: unknown, mediaUrl?: unknown): Promise<InvokeOutcome> {
  const vars = plain(variables)
  // The agent tools that fill a store template do not ask for utility only: marketing stops here, test mode included.
  if (channel === 'whatsapp' && NON_UTILITY_WA_SLUGS.includes(slug)) return { ok: false, status: 403, error: noteRefusal(slug, 'not_utility')! }
  if (toolFills(channel, slug, ctx.contact)) {
    if (channel === 'sms') return callTool(ctx, 'sendSms', { template: slug })
    // Only "missing" (details_needed) takes a value from the node; the tool fills the rest.
    const missing = typeof vars.missing === 'string' && vars.missing.trim() ? vars.missing.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8) : undefined
    return withRefusal(() => callTool(ctx, 'sendWhatsAppTemplate', { template: slug, ...(missing ? { missing } : {}) }))
  }
  // A store's customer hears only from the store, through the store's own messages (the branch above).
  if (isShopper(ctx.contact)) return { ok: false, status: 403, error: 'not_for_this_contact' }
  let out: Awaited<ReturnType<typeof import('../../whatsapp').sendLibraryTemplate>>
  try {
    // The same per-contact template quota the outreach tools keep; a test number has none.
    if (!ctx.testRecipient) {
      const [{ sendQuota }, { effectiveLimits }] = await Promise.all([import('../../agent/guards'), import('../../agent/limits')])
      const quota = await sendQuota(ctx.contact.id, 'template', effectiveLimits(), ctx.now)
      if (quota) return { ok: false, status: 403, error: quota }
    }
    const { sendLibraryTemplate } = await import('../../whatsapp')
    const button = typeof buttonUrl === 'string' && buttonUrl.trim() ? buttonUrl.trim() : undefined
    const media = typeof mediaUrl === 'string' && mediaUrl.trim() ? mediaUrl.trim() : undefined
    out = await sendLibraryTemplate(ctx.contact.id, { channel, slug, variables: vars, actor: actorOf(ctx), ...(button ? { buttonUrl: button } : {}), ...(media ? { mediaUrl: media } : {}) }, ctx.now)
  } catch (e) {
    return { ok: false, status: 400, error: errText(e) }
  }
  return out.ok
    ? { ok: true, status: 200, data: { sent: out.mode === 'sent', mode: out.mode, messageId: out.messageId } }
    : { ok: false, status: out.reason === 'failed' ? 400 : 403, error: out.reason === 'failed' ? out.error ?? 'failed' : out.reason }
}
