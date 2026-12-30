import { recordEvent } from '../events'
import { sendOutreachTemplate, type OutreachTemplate, type SendOutcome, type TemplateSendInput } from '../whatsapp'

// The links after a site goes live (publishSite and the publish queued for the end of a design). A link that did not
// go is put on the contact's timeline with why and rings the team's bell, so nobody is left with a site that went live in silence.

export type LinkFailure = { template: OutreachTemplate; reason: string; error?: string }

/** A live or claim link that did not go, or waits for the team (over the template limit): a bell for the team, once per contact while unread. */
export async function alertLinksNotSent(contactId: string, why: LinkFailure[] | string): Promise<void> {
  try {
    const [{ createAdminNotification }, { getContact }] = await Promise.all([import('@/lib/shared/admin-notify'), import('../contacts')])
    const c = await getContact(contactId)
    const who = c?.business_name?.trim() || 'a Showcase lead'
    const detail = typeof why === 'string' ? `held: ${why}` : why.map(f => `${f.template}: ${f.error || f.reason}`).join('; ')
    await createAdminNotification({
      type: 'outreach_links_failed',
      category: 'support',
      title: `Live link not sent: ${who}`,
      message: `The site is live, but its WhatsApp link did not reach the owner (${detail}). Send it again from the contact.`.slice(0, 500),
      link: `/workflows/contacts/${contactId}`,
      entityType: 'outreach_contact',
      entityId: contactId,
      severity: 'warning',
    })
  } catch (e) {
    console.error(`[outreach] link alert failed for contact ${contactId}:`, (e as Error)?.message)
  }
}

const errText = (e: unknown) => ((e as Error)?.message || 'unknown error').slice(0, 300)

/** One outreach template send; a throw comes back as a failed send with its message. */
export function sendTemplate(contactId: string, input: TemplateSendInput): Promise<SendOutcome> {
  return sendOutreachTemplate(contactId, input).catch((e): SendOutcome => ({ ok: false, reason: 'failed', error: errText(e) }))
}

/** How long after the live link the claim link follows, so the two do not arrive as one. */
export const CLAIM_AFTER_MS = 60_000

// The claim link is a bearer credential: never on the timeline, even inside a provider's error.
const failure = (template: OutreachTemplate, s: Extract<SendOutcome, { ok: false }>, claimUrl?: string | null, error = s.error): LinkFailure => ({
  template,
  reason: s.reason,
  ...(error ? { error: claimUrl ? error.split(claimUrl).join('[claim link]') : error } : {}),
})

/**
 * Sends the live link, and the claim link a minute after it has gone (CLAIM_AFTER_MS, in this process: a restart in
 * that minute loses it, and it can be asked for again). `publish_links_failed` records any that did not go; a claim
 * link held because the live one failed is recorded with it.
 */
export async function sendPublishLinks(
  contactId: string,
  urls: { liveUrl: string; claimUrl?: string | null },
  o: { language?: string | null; actor: string; callId: string | null }
): Promise<{ sent: boolean; failed: LinkFailure[] }> {
  const send = (template: OutreachTemplate, url: string) => sendTemplate(contactId, { template, url, language: o.language, actor: o.actor, callId: o.callId })
  const record = async (failed: LinkFailure[]) => {
    await recordEvent(contactId, 'publish_links_failed', { actor: o.actor, callId: o.callId, data: { failed } }).catch(() => {})
    await alertLinksNotSent(contactId, failed)
  }
  const claimUrl = urls.claimUrl
  const live = await send('site_live', urls.liveUrl)
  if (!live.ok) {
    const failed = [failure('site_live', live), ...(claimUrl ? [failure('claim', live, claimUrl, 'held: the live link did not go')] : [])]
    await record(failed)
    return { sent: false, failed }
  }
  if (claimUrl) {
    const later = setTimeout(() => {
      void send('claim', claimUrl).then(s => (s.ok ? undefined : record([failure('claim', s, claimUrl)])))
    }, CLAIM_AFTER_MS)
    later.unref?.()
  }
  return { sent: true, failed: [] }
}
