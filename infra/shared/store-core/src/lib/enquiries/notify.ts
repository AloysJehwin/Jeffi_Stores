import { factsTable } from '@jeffi/mail-shell'
import { adsRecipients, flag, readSetting } from '@/lib/google-ads/notify'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { ENQUIRIES_PATH, enquirySource, sourceName, type EnquiryKind, type EnquirySource } from './sources'

// Who hears of a new enquiry: the bell and a mail, each with its own switch in the settings of the sources. A buyer's name,
// phone and mail stay in the admin; the bell and the mail say what is asked for and where from.

export const ENQUIRY_SETTING = { bell: 'enquiries_bell', mail: 'enquiries_mail' } as const

export interface EnquirySwitches {
  bell: boolean
  mail: boolean
}

export async function enquirySwitches(): Promise<EnquirySwitches> {
  const [bell, mail] = await Promise.all([readSetting(ENQUIRY_SETTING.bell), readSetting(ENQUIRY_SETTING.mail)])
  return { bell: flag(bell, true), mail: flag(mail, true) }
}

export interface FreshEnquiry {
  id: string
  source: string
  kind: EnquiryKind
  received_at: Date | string
  product_name: string | null
  category_name: string | null
  quantity: string | null
  buyer_city: string | null
  buyer_state: string | null
}

const askedFor = (e: FreshEnquiry) => e.product_name || e.category_name || null
const placeOf = (e: FreshEnquiry) => [e.buyer_city, e.buyer_state].filter(Boolean).join(', ') || null
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)

const LISTED_IN_MAIL = 20

/** Tells the staff who may read enquiries. One enquiry gets its own bell and mail, several of one source share one. */
export async function tellStaff(fresh: FreshEnquiry[]): Promise<void> {
  if (!fresh.length) return
  const on = await enquirySwitches()
  const bySource = new Map<string, FreshEnquiry[]>()
  for (const e of fresh) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e])
  for (const [source, list] of bySource) {
    if (on.bell) await ring(source, list)
    // A mail that can't go out must not stop the next source.
    if (on.mail) await mail(source, list).catch(err => console.error(`[enquiries] no mail to the staff (${source})`, (err as Error)?.name))
  }
}

async function ring(source: string, list: FreshEnquiry[]): Promise<void> {
  const [one] = list
  const name = sourceName(source)
  const what = askedFor(one)
  await createAdminNotification({
    type: 'channel_enquiry',
    category: 'b2b',
    title: list.length > 1 ? `${list.length} new enquiries from ${name}` : cut(what ? `New ${name} enquiry: ${what}` : `New ${name} enquiry`, 200),
    message: list.length > 1 ? null : placeOf(one),
    link: list.length > 1 ? `${ENQUIRIES_PATH}?source=${source}&status=new` : `${ENQUIRIES_PATH}/${one.id}/view`,
    entityType: list.length > 1 ? null : 'enquiry',
    entityId: list.length > 1 ? null : one.id,
    scope: 'enquiries:read',
  })
}

/** A site that no longer takes the store's key: nothing comes in until somebody enters a new one. */
export async function tellOfProblem(source: EnquirySource): Promise<void> {
  await createAdminNotification({
    type: 'enquiry_source_problem',
    category: 'b2b',
    title: `${sourceName(source)} no longer hands out your enquiries`,
    message: 'It does not take the key or the details you entered. Check them.',
    link: enquirySource(source).settingsPath,
    severity: 'warning',
    scope: 'enquiries:write',
  })
}

async function mail(source: string, list: FreshEnquiry[]): Promise<void> {
  const to = await adsRecipients('enquiries:read')
  if (!to.length) return
  const { sendAuditedMail, mailShell, currentBrandNameAsync, currentAdminBaseUrlAsync, escapeHtml } = await import('@/lib/email/shared')
  const { sendStaffMail } = await import('@/lib/email/recipient')
  const { unlinked } = await import('@/lib/email/withdrawal')
  const [brand, adminBase] = await Promise.all([currentBrandNameAsync(), currentAdminBaseUrlAsync()])
  const [one] = list
  const many = list.length > 1
  const link = many ? `${adminBase}/enquiries?source=${source}&status=new` : `${adminBase}/enquiries/${encodeURIComponent(one.id)}/view`
  await sendStaffMail(to.join(', '), 'email.enquiry', async (address, m) => {
    const { t, f } = m
    const name = sourceName(source)
    const at = (e: FreshEnquiry) => f.date(new Date(e.received_at), { dateStyle: 'medium', timeStyle: 'short' })
    const what = (e: FreshEnquiry) => unlinked(cut(askedFor(e) ?? t('noProduct'), 120))
    const place = (e: FreshEnquiry) => unlinked(placeOf(e) ?? '')
    const rows: [string, string][] = many
      ? list.slice(0, LISTED_IN_MAIL).map(e => [at(e), [what(e), place(e)].filter(Boolean).join(' · ')])
      : ([
          [t('product'), what(one)],
          [t('quantity'), unlinked(one.quantity ?? '')],
          [t('place'), place(one)],
          [t('received'), at(one)],
        ].filter(([, v]) => v) as [string, string][])
    const intro = many ? t('introMany', { count: list.length, source: name }) : t('intro', { source: name })
    const more = list.length > LISTED_IN_MAIL ? t('more', { count: list.length - LISTED_IN_MAIL }) : null
    return sendAuditedMail({
      to: address,
      subject: many ? t('subjectMany', { count: list.length, source: name }) : t('subject', { source: name, what: what(one) }),
      html: mailShell({
        brand,
        ...m.frame,
        title: many ? t('titleMany') : t('title'),
        content: `<p>${escapeHtml(intro)}</p>${factsTable(rows)}${more ? `<p>${escapeHtml(more)}</p>` : ''}<div class="cta"><a href="${link}" class="button">${escapeHtml(many ? t('openMany') : t('open'))}</a></div>`,
      }),
      text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), ...(more ? [more] : []), '', `${many ? t('openMany') : t('open')}: ${link}`].join('\n'),
      kind: 'admin_notification',
      templateName: 'new_enquiry_admin',
      entityType: 'channel_enquiries',
      entityId: many ? null : one.id,
      locale: m.locale,
    })
  })
}
