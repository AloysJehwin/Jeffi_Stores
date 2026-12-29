import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { sendBillingEmail } from '@/lib/shared/ecom-emails'
import { mailFor } from '@/lib/email/recipient'
import { formatMoney } from '@jeffi/i18n'

// Owner emails about the workspace's subscription, in the owner's language. Lines are HTML.

export type BillingNotice =
  | { kind: 'payment_pending'; amount: number; currency: string; payUrl: string | null }
  | { kind: 'halted'; graceUntil: string; store: boolean }
  | { kind: 'trial_ending'; site: string; endsAt: string; /** A Showcase site's: the mail leads to its page. */ siteId?: string }
  | { kind: 'coupon_trial_ending'; addon: 'ad_free' | 'messaging_addon' | 'showcase_site' | 'showcase_multilingual'; code: string; endsAt: string }
  | { kind: 'trial_ended'; site: string }
  | { kind: 'site_paused'; site: string }
  | { kind: 'migrate_announce' | 'migrate_remind'; deadline: string; items: string[] }
  | { kind: 'migrate_ended'; items: string[] }
  | { kind: 'store_closing'; closesAt: string }

const CONSOLE = `https://ecom.${ROOT_DOMAIN}/dashboard`
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }
const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!)

async function ownerOf(tenantId: string): Promise<{ email: string; name: string | null; slug: string; store: string | null } | null> {
  const r = await controlPlanePool().query<{ email: string; name: string | null; slug: string; store: string | null }>(
    `SELECT o.email, o.name, t.slug, t.display_name AS store FROM owner_tenants ot JOIN owners o ON o.id = ot.owner_id JOIN tenants t ON t.id = ot.tenant_id
      WHERE ot.tenant_id = $1 ORDER BY ot.created_at LIMIT 1`,
    [tenantId]
  )
  return r.rows[0] ?? null
}

export async function notifyBilling(tenantId: string, n: BillingNotice): Promise<void> {
  const owner = await ownerOf(tenantId)
  if (!owner?.email) return
  const m = await mailFor('email.owner.billing', { kind: 'owner', email: owner.email })
  const day = (d: Date | string) => m.f.date(d, DAY)
  const strong = (chunks: string) => `<strong>${chunks}</strong>`
  const q = `?tenant=${encodeURIComponent(owner.slug)}`
  const billing = { href: `${CONSOLE}/billing${q}`, label: m.t('openBilling') }
  const subscribe = { href: `${CONSOLE}/billing/subscribe${q}`, label: m.t('setUp') }
  const list = (items: string[]) => `<ul style="margin:0 0 14px;padding-left:18px;">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`
  const send = (mail: Omit<Parameters<typeof sendBillingEmail>[1], 'locale'>) =>
    sendBillingEmail({ email: owner.email, name: owner.name }, { ...mail, locale: m.locale })

  switch (n.kind) {
    case 'payment_pending':
      return send({
        subject: m.t('paymentPending.subject'),
        title: m.t('paymentPending.title'),
        // In the bill's currency, in the owner's format; rupees as before.
        lines: [m.t('paymentPending.line', { amount: n.currency === 'INR' ? inr(n.amount) : formatMoney(n.amount, { currency: n.currency, locale: m.locale }) })],
        cta: n.payUrl ? { href: n.payUrl, label: m.t('paymentPending.cta') } : billing,
      })
    case 'halted':
      return send({
        subject: m.t('halted.subject'),
        title: m.t('halted.title'),
        lines: [m.t('halted.stopped'), n.store ? m.t('halted.suspended') : m.t('halted.running')],
        warn: m.t('halted.warn', { date: day(n.graceUntil) }),
        cta: billing,
      })
    case 'trial_ending':
      return send({
        subject: m.t('trialEnding.subject', { site: n.site, date: day(n.endsAt) }),
        title: m.t('trialEnding.title'),
        lines: [m.t.markup('trialEnding.line', { site: esc(n.site), date: day(n.endsAt), strong })],
        cta: n.siteId ? { href: `${CONSOLE}/showcase/${encodeURIComponent(n.siteId)}${q}`, label: m.t('trialEnding.cta') } : billing,
      })
    case 'coupon_trial_ending': {
      const addon = m.t(`addonNames.${n.addon}`)
      return send({
        subject: m.t('couponTrialEnding.subject', { addon, date: day(n.endsAt) }),
        title: m.t('couponTrialEnding.title'),
        lines: [m.t.markup('couponTrialEnding.line', { code: esc(n.code), addon: esc(addon), date: day(n.endsAt), strong })],
        cta: billing,
      })
    }
    case 'trial_ended':
    case 'site_paused':
      return send({
        subject: m.t('offline.subject', { site: n.site }),
        title: m.t('offline.title'),
        lines: [
          m.t.markup(n.kind === 'trial_ended' ? 'offline.trialEnded' : 'offline.unpaid', { site: esc(n.site), strong }),
          m.t('offline.bringBack'),
        ],
        cta: billing,
      })
    case 'migrate_announce':
    case 'migrate_remind':
      return send({
        subject: n.kind === 'migrate_announce' ? m.t('migrate.announceSubject') : m.t('migrate.remindSubject', { date: day(n.deadline) }),
        title: m.t('migrate.title'),
        lines: [m.t('migrate.moving'), list(n.items), m.t('migrate.credited')],
        warn: m.t('migrate.warn', { date: day(n.deadline) }),
        cta: subscribe,
      })
    case 'migrate_ended':
      return send({
        subject: m.t('migrateEnded.subject'),
        title: m.t('migrateEnded.title'),
        lines: [m.t('migrateEnded.notMoved'), list(n.items), m.t('migrateEnded.bringBack')],
        cta: subscribe,
      })
    case 'store_closing':
      return send({
        subject: m.t('storeClosing.subject', { date: day(n.closesAt) }),
        title: m.t('storeClosing.title'),
        lines: [m.t.markup('storeClosing.line', { store: esc(owner.store || owner.slug), date: day(n.closesAt), strong }), m.t('storeClosing.keep')],
        cta: billing,
      })
  }
}
