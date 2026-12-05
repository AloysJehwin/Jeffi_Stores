import { createFormatters, resolveRecipientLocale, type Locale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { getPreferredLocale } from '@/lib/i18n/preference'
import { getOwnerById } from '@/lib/tenant-registry/owners'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { sendShowcaseLeadEmail } from '@/lib/shared/ecom-emails'
import { showcaseHost } from '@/lib/showcase/host'
import { phoneLinks } from '@/lib/showcase/phone'
import type { ShowcaseLead, ShowcaseSiteRow } from '@/lib/showcase/store'

const ROOT = process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'
const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!)
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
const RECEIVED: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }

/** The enquiry email: who wrote, how to answer them and which site. Everything the visitor typed is escaped. */
export async function leadEmail(site: ShowcaseSiteRow, lead: ShowcaseLead, locale: Locale, tenantSlug?: string) {
  const t = await getTranslator(locale, 'showcase.leadEmail')
  const host = showcaseHost(site.slug)
  const business = oneLine(site.business.name ?? '') || host
  const name = oneLine(lead.name) || t('visitor')
  const { tel, whatsapp: wa } = lead.phone ? phoneLinks(lead.phone) : { tel: '', whatsapp: '' }
  const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`
  const reach = tel && wa ? 'Both' : tel ? 'Call' : wa ? 'Whatsapp' : ''
  // i18n-keys: showcase.leadEmail.reply.*
  // i18n-keys: showcase.leadEmail.noEmail.*
  const answer = lead.email
    ? t(`reply.${reach ? `or${reach}` : 'only'}`, { name: esc(name) })
    : reach
      ? t(`noEmail.use${reach}`, { name: esc(name), phone: esc(lead.phone!) })
      : ''
  const message = lead.message ? oneLine(lead.message) : ''
  return {
    locale,
    subject: t('subject', { name: name.slice(0, 80), business: business.slice(0, 60) }),
    preheader: message ? `${name}: ${message.slice(0, 140)}` : t('preheader', { name, business, host }),
    title: t('title'),
    lines: [
      t.markup('intro', { name: esc(name), business: esc(business), host: esc(host), strong: chunks => `<strong>${chunks}</strong>` }),
      ...(answer ? [answer] : []),
    ],
    rows: [
      { label: t('name'), value: esc(name) },
      ...(lead.phone ? [{ label: t('phone'), value: [tel ? link(tel, lead.phone) : esc(lead.phone), wa && link(wa, 'WhatsApp')].filter(Boolean).join(' &middot; ') }] : []),
      ...(lead.email ? [{ label: t('email'), value: link(`mailto:${lead.email}`, lead.email) }] : []),
      ...(lead.message ? [{ label: t('message'), value: esc(lead.message).replace(/\r?\n/g, '<br>') }] : []),
      { label: t('received'), value: esc(createFormatters(locale).date(lead.createdAt, RECEIVED)) },
    ],
    cta: { href: `https://ecom.${ROOT}/dashboard/showcase/${site.id}/leads${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ''}`, label: t('cta') },
    replyTo: lead.email || null,
  }
}

/** Tell the site's owner about a new enquiry; replying to the email answers the visitor. */
export async function emailLeadToOwner(site: ShowcaseSiteRow, lead: ShowcaseLead): Promise<void> {
  const owner = await getOwnerById(site.ownerId)
  if (!owner?.email) return
  // The console opens on the workspace the site belongs to.
  const slug = site.tenantId
    ? ((await controlPlanePool().query(`SELECT slug FROM tenants WHERE id = $1`, [site.tenantId]).catch(() => null))?.rows[0]?.slug as string | undefined)
    : undefined
  const locale = resolveRecipientLocale({ preferred: await getPreferredLocale({ type: 'owner', id: owner.id }) })
  const mail = await leadEmail(site, lead, locale, slug)
  await sendShowcaseLeadEmail({ email: owner.email, name: owner.name }, mail)
}
