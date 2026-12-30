import { findTokenKeys, renderConditionals, renderTemplate, stripDoubleBraceTokens } from '@/lib/templates/variables-shared'
import { bridgeVars } from '@/lib/templates/var-bridge'
import type { Contact, Step } from './types'

// Merge fields for ecom campaigns: {firstName}, {name}, {company}, {city}, {email}, {phone}, custom fields by key,
// plus {unsubscribeUrl}, {ctaUrl} and {coupon}: the code of the step's coupon, else the list's own column of that name.
// {{snake_case}} works too. A field a contact lacks renders empty.

export type MergeContact = Pick<Contact, 'name' | 'email' | 'phone' | 'company' | 'city'> & { fields?: Record<string, string> | null }

export const MERGE_FIELDS = ['firstName', 'name', 'company', 'city', 'email', 'phone', 'unsubscribeUrl', 'ctaUrl', 'coupon'] as const

/** there = what stands for a missing first name. */
export function mergeVars(c: MergeContact, links: { unsubscribeUrl?: string; ctaUrl?: string; coupon?: string } = {}, there = 'there'): Record<string, string> {
  const name = (c.name || '').trim()
  return bridgeVars({
    ...(c.fields ?? {}),
    firstName: name.split(/\s+/)[0] || there,
    name,
    company: c.company || '',
    city: c.city || '',
    email: c.email || '',
    phone: c.phone || '',
    unsubscribeUrl: links.unsubscribeUrl || '',
    ctaUrl: links.ctaUrl || '',
    coupon: links.coupon || c.fields?.coupon || '',
  })
}

/** Whether a text or link of the step writes {coupon}. */
export function namesCoupon(s: Pick<Step, 'email' | 'whatsapp' | 'sms'>): boolean {
  const texts = [...Object.values(s.email ?? {}), ...[s.whatsapp, s.sms].flatMap(t => (t ? [...Object.values(t.vars), t.buttonUrl] : []))]
  return texts.some(x => !!x && findTokenKeys(x).includes('coupon'))
}

/** Fills a template; html escapes the values. */
export function renderMerge(template: string, vars: Record<string, string>, html: boolean): string {
  if (!template) return ''
  const v = { ...vars }
  const known = new Set(Object.keys(v).map(k => k.toLowerCase()))
  for (const k of findTokenKeys(template)) if (!known.has(k)) v[k] = ''
  return stripDoubleBraceTokens(renderTemplate(renderConditionals(template, v), v, { escape: html }))
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A body typed as plain text becomes paragraphs; one with HTML tags is kept as written. */
export function bodyHtml(body: string): string {
  if (/<(p|div|table|br|a|h[1-6]|ul|ol|img|strong|em|span)\b/i.test(body)) return body
  return body
    .trim()
    .split(/\n{2,}/)
    .map(p => `<p style="margin:0 0 14px;line-height:1.6">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** The email's call-to-action button. */
export const ctaButton = (label: string, url: string) =>
  `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#111827;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>`

/** Every http(s) link in the HTML passed through wrap (click tracking); mailto, tel and the unsubscribe link are left alone. */
export function wrapLinks(html: string, wrap: (url: string) => string, skip: string[] = []): string {
  return html.replace(/href=(["'])(https?:\/\/[^"']+)\1/gi, (m, q: string, url: string) => {
    const raw = url.replace(/&amp;/g, '&')
    if (skip.includes(raw)) return m
    return `href=${q}${wrap(raw).replace(/&/g, '&amp;')}${q}`
  })
}
