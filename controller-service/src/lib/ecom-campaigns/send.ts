import { sendEcomMarketingEmail } from '@/lib/shared/ecom-emails'
import { sendByTemplate, type SendByTemplateInput } from '@/lib/shared/send-by-template'
import { bodyHtml, ctaButton, mergeVars, renderMerge, wrapLinks, type MergeContact } from './render'
import { clickUrl, openUrl, unsubscribeUrl, withCoupon, withUtm } from './tracking'
import type { Channel, EmailContent, Step, TemplateContent } from './types'

// One message to one destination. Email goes out from ecom's own sender; WhatsApp and SMS through the library
// from ecom's number (audience 'ecom'), not as the platform, so Site Controls' switches still apply.

export interface Rendered {
  subject?: string
  preheader?: string
  html?: string
  variables?: Record<string, string>
  /** The variables for a copy in another language: a missing name has its own word there. */
  localize?: SendByTemplateInput['localize']
  buttonUrl?: string
}

export interface Outcome {
  status: 'sent' | 'failed' | 'skipped'
  reason?: string
  providerRef?: string | null
  /** The language a WhatsApp or SMS went out in. */
  locale?: string | null
}

interface RenderOptions {
  token: string
  campaign: string
  /** linkMark of this step, on its links. */
  mark?: string
  /** The code of the step's coupon. */
  coupon?: string
  track: boolean
}

const buttonLink = (url: string | undefined, contact: MergeContact, channel: Channel, o: RenderOptions) =>
  url ? withUtm(withCoupon(renderMerge(url, mergeVars(contact, { coupon: o.coupon }), false), o.coupon), o.campaign, channel, o.mark) : ''

export function renderEmail(e: EmailContent, contact: MergeContact, o: RenderOptions): Rendered {
  const unsub = unsubscribeUrl(o.token)
  const cta = buttonLink(e.ctaUrl, contact, 'email', o)
  const vars = mergeVars(contact, { unsubscribeUrl: unsub, ctaUrl: cta, coupon: o.coupon })
  let html = renderMerge(bodyHtml(e.body), vars, true)
  if (cta && e.ctaLabel) html += ctaButton(renderMerge(e.ctaLabel, vars, false), cta)
  if (o.track) {
    html = wrapLinks(html, url => clickUrl(o.token, url), [unsub])
    html += `<img src="${openUrl(o.token)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`
  }
  return { subject: renderMerge(e.subject, vars, false), preheader: e.preheader ? renderMerge(e.preheader, vars, false) : undefined, html }
}

export function renderTemplateVars(t: TemplateContent, contact: MergeContact, o: RenderOptions & { channel: 'whatsapp' | 'sms' }): Rendered {
  const link = buttonLink(t.buttonUrl, contact, o.channel, o)
  const fill = (there?: string) => {
    const vars = mergeVars(contact, { unsubscribeUrl: unsubscribeUrl(o.token), ctaUrl: link, coupon: o.coupon }, there)
    return Object.fromEntries(Object.entries(t.vars).map(([k, v]) => [k, renderMerge(v, vars, false).slice(0, 1000)]))
  }
  return { variables: fill(), localize: contact.name?.trim() ? undefined : tr => fill(tr('fallback.name')), buttonUrl: link ? (o.track ? clickUrl(o.token, link) : link) : undefined }
}

export function renderStep(step: Step, channel: Channel, contact: MergeContact, o: RenderOptions): Rendered {
  if (channel === 'email') return renderEmail(step.email!, contact, o)
  return renderTemplateVars(step[channel]!, contact, { ...o, channel })
}

export async function deliver(channel: Channel, step: Step, to: string, r: Rendered, o: { campaignId: string; token: string; locale?: string }): Promise<Outcome> {
  if (channel === 'email') {
    try {
      const res = await sendEcomMarketingEmail({ to, subject: r.subject!, content: r.html!, preheader: r.preheader, unsubscribeUrl: unsubscribeUrl(o.token), campaignId: o.campaignId })
      return { status: 'sent', providerRef: res?.messageId ?? null }
    } catch (e: any) {
      return { status: 'failed', reason: String(e?.message || 'send failed').slice(0, 300) }
    }
  }
  const t = step[channel]!
  const res = await sendByTemplate({
    channel, slug: t.slug, to, variables: r.variables, buttonUrl: channel === 'whatsapp' ? r.buttonUrl : undefined,
    audience: 'ecom', reference: `ecom_campaign:${o.campaignId}`, locale: o.locale, localize: r.localize,
  })
  if (res.status === 'skipped') return { status: 'skipped', reason: res.error || 'skipped' }
  if (res.status === 'failed') return { status: 'failed', reason: String(res.code || res.error || 'failed').slice(0, 300) }
  return { status: 'sent', providerRef: res.providerSid ?? null, locale: res.locale }
}
