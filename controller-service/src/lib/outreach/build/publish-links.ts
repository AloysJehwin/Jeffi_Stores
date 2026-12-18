import { recordEvent } from '../events'
import { sendOutreachTemplate, type OutreachTemplate, type SendOutcome, type TemplateSendInput } from '../whatsapp'

// The links after a site goes live (publishSite and the publish queued for the end of a design). A link that did not
// go is put on the contact's timeline with why, so the team sees it instead of a site that went live in silence.

export type LinkFailure = { template: OutreachTemplate; reason: string; error?: string }

const errText = (e: unknown) => ((e as Error)?.message || 'unknown error').slice(0, 300)

/** One outreach template send; a throw comes back as a failed send with its message. */
export function sendTemplate(contactId: string, input: TemplateSendInput): Promise<SendOutcome> {
  return sendOutreachTemplate(contactId, input).catch((e): SendOutcome => ({ ok: false, reason: 'failed', error: errText(e) }))
}

/** Sends the live link and, when there is one, the claim link; records `publish_links_failed` for any that did not go. */
export async function sendPublishLinks(
  contactId: string,
  urls: { liveUrl: string; claimUrl?: string | null },
  o: { language?: string | null; actor: string; callId: string | null }
): Promise<{ sent: boolean; failed: LinkFailure[] }> {
  const send = (template: OutreachTemplate, url: string) => sendTemplate(contactId, { template, url, language: o.language, actor: o.actor, callId: o.callId })
  const live = await send('site_live', urls.liveUrl)
  const claim = urls.claimUrl ? await send('claim', urls.claimUrl) : null
  const failed: LinkFailure[] = []
  for (const [template, s] of [['site_live', live], ['claim', claim]] as const)
    // The claim link is a bearer credential: never on the timeline, even inside a provider's error.
    if (s && !s.ok) failed.push({ template, reason: s.reason, ...(s.error ? { error: urls.claimUrl ? s.error.split(urls.claimUrl).join('[claim link]') : s.error } : {}) })
  if (failed.length) await recordEvent(contactId, 'publish_links_failed', { actor: o.actor, callId: o.callId, data: { failed } }).catch(() => {})
  return { sent: !failed.length, failed }
}
