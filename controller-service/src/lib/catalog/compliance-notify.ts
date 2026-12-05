import 'server-only'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { sendComplianceEmail } from '@/lib/shared/ecom-emails'
import { mailFor, type Mail } from '@/lib/email/recipient'
import { platformAdminEmail } from '@/lib/catalog/brand'
import { getTranslator } from '@jeffi/i18n/load'
import { DOCS, daysUntil, todayIst } from './compliance'
import { KYB_DOCS } from '@controller/lib/kyb/requirements'

// Mail about a store's licences: to the owner when one is not accepted, about to lapse or lapsed; to the platform admin
// when the owner sends one from the console. Lines and rows of the owner mail are HTML, so everything typed is escaped.
// Each goes out in the reader's language; licence names and their number labels are the official English ones.

export const LICENCES_PAGE = `https://ecom.${ROOT_DOMAIN}/dashboard/licences`
/** Where KYB documents (PAN card, GST certificate, registration proofs) are replaced. */
export const BUSINESS_PAGE = `https://ecom.${ROOT_DOMAIN}/dashboard/business`
/** Stores whose owner has the console to fix a licence in; an application still under review is settled with its KYC. */
export const CONSOLE_STATUSES = ['active', 'provisioning', 'suspended']

const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!)
const day = (m: Mail, iso: string) => m.f.date(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const strong = (chunks: string) => `<strong>${chunks}</strong>`
const forOwner = (owner: Owner) => mailFor('email.owner.compliance', { kind: 'owner', email: owner.email })
const docName = (type: string) => DOCS[type]?.name ?? KYB_DOCS[type]?.label ?? type

interface Owner {
  email: string
  name: string | null
}
interface Doc {
  doc_type: string
  doc_number: string | null
  /** YYYY-MM-DD */
  expires_on: string | null
}
export interface ExpiryNotice extends Doc {
  /** Days before the date (30, 7), or 0 once it has passed. */
  notice: number
}

const docRows = (m: Mail, d: Doc, lapsed = false) => [
  ...(d.doc_number ? [{ label: DOCS[d.doc_type]?.numberLabel ?? KYB_DOCS[d.doc_type]?.numberLabel ?? m.t('number'), value: esc(d.doc_number) }] : []),
  ...(d.expires_on ? [{ label: lapsed ? m.t('expiredOn') : m.t('validUntil'), value: day(m, d.expires_on) }] : []),
]

/** The platform admin did not accept a document the owner has to replace. */
export async function notifyDocumentRejected(owner: Owner, store: string, doc: Doc, note: string | null): Promise<void> {
  const name = docName(doc.doc_type)
  // A KYB document (PAN card, GST certificate, registration proof) is replaced on Business verification.
  const kyb = !DOCS[doc.doc_type] && !!KYB_DOCS[doc.doc_type]
  const m = await forOwner(owner)
  const reason = note ? (await getTranslator(m.locale, 'email.platform')).markup('reason', { reason: esc(note), strong }) : null
  await sendComplianceEmail(owner, {
    locale: m.locale,
    subject: m.t('rejected.subject', { store, document: name }),
    title: m.t(kyb ? 'rejected.titleKyb' : 'rejected.titleLicence'),
    lines: [
      m.t.markup('rejected.line', { document: esc(name), store: esc(store), strong }),
      m.t(kyb ? 'rejected.fixKyb' : 'rejected.fixLicence'),
    ],
    rows: docRows(m, doc),
    ...(reason ? { warn: reason } : {}),
    cta: { href: kyb ? BUSINESS_PAGE : LICENCES_PAGE, label: m.t('rejected.cta') },
  })
}

/** The sentence about one licence that is still valid, whole for each way of saying how soon. */
function expiringLead(m: Mail, n: number, values: { document: string; store: string; date: string }): string {
  if (n <= 0) return m.t.markup('expiry.one.todayLead', { ...values, strong })
  if (n === 1) return m.t.markup('expiry.one.tomorrowLead', { ...values, strong })
  return m.t.markup('expiry.one.inDaysLead', { ...values, count: n, days: String(n), strong })
}

/** One store's licences that are about to lapse or have: one email however many there are. */
export async function notifyExpiry(owner: Owner, store: string, docs: ExpiryNotice[], today = todayIst()): Promise<void> {
  if (!docs.length) return
  const m = await forOwner(owner)
  const lapsed = docs.some(d => d.notice === 0)
  const one = docs.length === 1 ? docs[0] : null
  const s = esc(store)
  const counted = { store, count: docs.length, number: String(docs.length) }
  const subject = one
    ? lapsed
      ? m.t('expiry.one.expiredSubject', { store, document: docName(one.doc_type) })
      : m.t('expiry.one.expiresSubject', { store, document: docName(one.doc_type), date: day(m, one.expires_on!) })
    : m.t(lapsed ? 'expiry.many.expiredSubject' : 'expiry.many.expiresSubject', counted)
  const about = one ? { document: esc(docName(one.doc_type)), store: s, date: day(m, one.expires_on!) } : null
  const lead = about
    ? lapsed
      ? m.t.markup('expiry.one.expiredLead', { ...about, strong })
      : expiringLead(m, daysUntil(one!.expires_on!, today), about)
    : m.t.markup(lapsed ? 'expiry.many.expiredLead' : 'expiry.many.expiresLead', { store: s, strong })
  await sendComplianceEmail(owner, {
    locale: m.locale,
    subject,
    title: m.t(lapsed ? (one ? 'expiry.title.oneExpired' : 'expiry.title.manyExpired') : one ? 'expiry.title.oneExpiring' : 'expiry.title.manyExpiring'),
    lines: [lead, m.t('expiry.review')],
    rows: one
      ? docRows(m, one, lapsed)
      : docs.map(d => ({
          label: esc(docName(d.doc_type)),
          value: `${d.doc_number ? `${esc(d.doc_number)} · ` : ''}${m.t(d.notice === 0 ? 'expiry.rowExpired' : 'expiry.rowValid', { date: day(m, d.expires_on!) })}`,
        })),
    cta: { href: LICENCES_PAGE, label: m.t(one ? 'expiry.ctaOne' : 'expiry.ctaMany') },
  })
}

/** The owner sent a licence from the console: the platform admin reviews it on the store's KYC tab. */
export async function alertDocumentSubmitted(
  tenant: { id: string; slug: string; display_name: string },
  doc: Doc & { category: string },
  replaced: boolean
): Promise<void> {
  const { sendPlatformAlert } = await import('@controller/lib/provisioning/alerts')
  const { controllerBaseUrl } = await import('@/lib/controller-auth/emails')
  const m = await mailFor('email.controllerStaff.licenceReview', { kind: 'controller', email: platformAdminEmail() })
  const name = docName(doc.doc_type)
  const body = [
    m.t('store', { store: tenant.display_name, slug: tenant.slug }),
    m.t(replaced ? 'documentReplaces' : 'document', { document: name }),
    m.t('category', { category: doc.category }),
    ...(doc.doc_number ? [m.t('number', { number: doc.doc_number })] : []),
    ...(doc.expires_on ? [m.t('validUntil', { date: doc.expires_on })] : []),
    '',
    `${controllerBaseUrl()}/tenants/${tenant.id}?tab=kyc`,
  ].join('\n')
  await sendPlatformAlert(m.t('subject', { document: name, store: tenant.display_name }), body, {
    kind: 'compliance_review',
    chrome: 'licenceReview',
  })
}
