import { getOwnerById } from '@/lib/tenant-registry/owners'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { sendShowcaseLeadEmail } from '@/lib/shared/ecom-emails'
import { mailFor, type Mail } from '@/lib/email/recipient'
import { showcaseHost } from '@/lib/showcase/host'
import { phoneLinks } from '@/lib/showcase/phone'
import type { ShowcaseLead, ShowcaseSiteRow } from '@/lib/showcase/store'

const ROOT = process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'
const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!)
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
const RECEIVED: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }

/** The enquiry email: who wrote, how to answer them and which site. Everything the visitor typed is escaped. */
export function leadEmail(m: Mail, site: ShowcaseSiteRow, lead: ShowcaseLead, tenantSlug?: string) {
  const host = showcaseHost(site.slug)
  const business = oneLine(site.business.name ?? '') || host
  const name = oneLine(lead.name) || m.t('visitor')
  const { tel, whatsapp: wa } = lead.phone ? phoneLinks(lead.phone) : { tel: '', whatsapp: '' }
  const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`
  // The ways to reach them besides email: one whole sentence for each.
  const reach = tel && wa ? 'both' : tel ? 'call' : wa ? 'whatsapp' : null
  const answer = lead.email
    ? m.t(`answer.${reach ?? 'replyOnly'}`, { name: esc(name) })
    : reach
      ? m.t(`noEmail.${reach}`, { name: esc(name), phone: esc(lead.phone!) })
      : ''
  const message = lead.message ? oneLine(lead.message) : ''
  return {
    subject: m.t('subject', { name: name.slice(0, 80), business: business.slice(0, 60) }),
    preheader: message ? `${name}: ${message.slice(0, 140)}` : m.t('preheader', { name, business, host }),
    title: m.t('title'),
    lines: [
      m.t.markup('contacted', { name: esc(name), business: esc(business), host: esc(host), strong: chunks => `<strong>${chunks}</strong>` }),
      ...(answer ? [answer] : []),
    ],
    rows: [
      { label: m.t('row.name'), value: esc(name) },
      ...(lead.phone ? [{ label: m.t('row.phone'), value: [tel ? link(tel, lead.phone) : esc(lead.phone), wa && link(wa, 'WhatsApp')].filter(Boolean).join(' &middot; ') }] : []),
      ...(lead.email ? [{ label: m.t('row.email'), value: link(`mailto:${lead.email}`, lead.email) }] : []),
      ...(lead.message ? [{ label: m.t('row.message'), value: esc(lead.message).replace(/\r?\n/g, '<br>') }] : []),
      { label: m.t('row.received'), value: esc(m.f.date(lead.createdAt, RECEIVED)) },
    ],
    cta: { href: `https://ecom.${ROOT}/dashboard/showcase/${site.id}/leads${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ''}`, label: m.t('cta') },
    replyTo: lead.email || null,
    locale: m.locale,
  }
}

/** Tell the site's owner about a new enquiry, in their language; replying to the email answers the visitor. */
export async function emailLeadToOwner(site: ShowcaseSiteRow, lead: ShowcaseLead): Promise<void> {
  const owner = await getOwnerById(site.ownerId)
  if (!owner?.email) return
  // The console opens on the workspace the site belongs to.
  const slug = site.tenantId
    ? ((await controlPlanePool().query(`SELECT slug FROM tenants WHERE id = $1`, [site.tenantId]).catch(() => null))?.rows[0]?.slug as string | undefined)
    : undefined
  const m = await mailFor('email.showcase.lead', { kind: 'owner', email: owner.email })
  await sendShowcaseLeadEmail({ email: owner.email, name: owner.name }, leadEmail(m, site, lead, slug))
}
