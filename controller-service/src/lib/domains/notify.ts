import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { sendDomainEmail } from '@/lib/shared/ecom-emails'
import { mailFor, type Mail } from '@/lib/email/recipient'

// Owner emails about a bought domain, in the owner's language. Never throws: a failed email must not stall the job.

const ECOM = () => (process.env.NEXT_PUBLIC_ECOM_URL || 'https://ecom.jeffistores.in').replace(/\/$/, '')
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }

export type DomainNotice =
  | { kind: 'active'; domain: string; hosts: string[]; expiresAt: string | null; renewalPriceInr: number | null; autoRenew: boolean; email: string }
  | { kind: 'failed'; domain: string; reason: string; refundedInr: number }
  | { kind: 'cancelled'; domain: string; reason: string }
  | { kind: 'wallet_short'; domain: string; priceInr: number; balanceInr: number }
  | { kind: 'renewal_short'; domain: string; priceInr: number; balanceInr: number; expiresAt: string; cutoff: string }
  | { kind: 'renewal_failed'; domain: string; reason: string; refundedInr: number; expiresAt: string }
  | { kind: 'renewal_lapsed'; domain: string; expiresAt: string }
  | { kind: 'renewed'; domain: string; priceInr: number; expiresAt: string }
  | { kind: 'renewal_off'; domain: string; expiresAt: string; renewalPriceInr: number }
  | { kind: 'expired'; domain: string }

/** siteId: the domain was bought for that Showcase site, whose domain page the email links to. */
function compose(m: Mail, n: DomainNotice, siteId: string | null = null): Parameters<typeof sendDomainEmail>[1] {
  const what = siteId ? 'site' : 'store'
  const day = (d: Date | string) => m.f.date(d, DAY)
  const { domain } = n
  const cta = siteId
    ? { href: `${ECOM()}/dashboard/showcase/${siteId}/domain`, label: m.t('openSiteDomain') }
    : { href: `${ECOM()}/dashboard/domains`, label: m.t('openDomains') }
  const topUp = { href: `${ECOM()}/dashboard/wallet`, label: m.t('topUpWallet') }
  switch (n.kind) {
    case 'active': {
      const warn = m.t('active.confirmContact', { email: n.email })
      const renews = () => {
        const date = day(n.expiresAt!)
        const price = n.renewalPriceInr ? inr(n.renewalPriceInr) : null
        if (price) return m.t(n.autoRenew ? 'active.renewsPrice' : 'active.renewsPriceOff', { date, price })
        return n.autoRenew ? date : m.t('active.renewsOff', { date })
      }
      const renewsRow = n.expiresAt ? [{ label: m.t('row.renewsOn'), value: renews() }] : []
      if (siteId)
        return {
          subject: m.t('active.subject', { domain }),
          title: m.t('active.subject', { domain }),
          lines: [m.t('active.servesSite')],
          rows: [{ label: m.t('row.site'), value: `https://${domain}` }, ...renewsRow],
          warn,
          cta,
        }
      const also = n.hosts.filter(h => h !== domain && !h.startsWith('www.') && !h.startsWith('admin.'))
      return {
        subject: m.t('active.subject', { domain }),
        title: m.t('active.subject', { domain }),
        lines: [m.t('active.servesStore')],
        rows: [
          { label: m.t('row.store'), value: `https://${domain}` },
          { label: m.t('row.adminPanel'), value: `https://admin.${domain}` },
          ...(also.length ? [{ label: m.t('row.also'), value: also.join(', ') }] : []),
          ...renewsRow,
        ],
        warn,
        cta,
      }
    }
    case 'failed':
      return {
        subject: m.t('failed.subject', { domain }),
        title: m.t('failed.title', { domain }),
        lines: [m.t('failed.reason', { reason: n.reason }), m.t('failed.refunded', { amount: inr(n.refundedInr) })],
        cta,
      }
    case 'cancelled': {
      // The one reason we write ourselves (orders.ts); anything else stays as it was given.
      const reason = n.reason === `${domain} is no longer available.` ? m.t('cancelled.unavailable', { domain }) : n.reason
      const title = m.t('cancelled.subject', { domain })
      return { subject: title, title, lines: [reason, m.t('cancelled.nothingCharged')], cta }
    }
    case 'wallet_short':
      return {
        subject: m.t('walletShort.subject', { domain }),
        title: m.t('walletShort.subject', { domain }),
        lines: [m.t('walletShort.line', { domain, price: inr(n.priceInr), balance: inr(n.balanceInr), missing: inr(n.priceInr - n.balanceInr) })],
        cta: topUp,
      }
    case 'renewal_short':
      return {
        subject: m.t('renewalShort.subject', { domain }),
        title: m.t('renewalShort.title', { domain }),
        lines: [
          m.t('renewalShort.cost', { domain, date: day(n.expiresAt), price: inr(n.priceInr), balance: inr(n.balanceInr) }),
          m.t('renewalShort.retry', { date: day(n.cutoff) }),
        ],
        cta: topUp,
      }
    case 'renewal_failed': {
      const title = m.t('renewalFailed.subject', { domain })
      return {
        subject: title,
        title,
        lines: [
          m.t('renewalFailed.reason', { reason: n.reason }),
          m.t('renewalFailed.refunded', { amount: inr(n.refundedInr), date: day(n.expiresAt) }),
        ],
        cta,
      }
    }
    case 'renewal_lapsed':
      return {
        subject: m.t('lapsed.subject', { domain }),
        title: m.t('lapsed.title', { domain, date: day(n.expiresAt) }),
        lines: [m.t(`lapsed.${what}`, { domain })],
        cta,
      }
    case 'renewed': {
      const title = m.t('renewed.subject', { domain })
      return { subject: title, title, lines: [m.t('renewed.line', { domain, date: day(n.expiresAt), price: inr(n.priceInr) })], cta }
    }
    case 'renewal_off':
      return {
        subject: m.t('renewalOff.subject', { domain, date: day(n.expiresAt) }),
        title: m.t('renewalOff.title', { domain }),
        lines: [m.t('renewalOff.line', { domain, date: day(n.expiresAt), price: inr(n.renewalPriceInr) })],
        cta,
      }
    case 'expired': {
      const title = m.t('expired.subject', { domain })
      return { subject: title, title, lines: [m.t(`expired.${what}`, { domain })], cta }
    }
  }
}

export async function notifyDomain(tenantId: string, notice: DomainNotice): Promise<void> {
  try {
    const r = await controlPlanePool().query(
      `SELECT o.email, o.name FROM owner_tenants ot JOIN owners o ON o.id = ot.owner_id WHERE ot.tenant_id = $1 ORDER BY ot.created_at LIMIT 1`,
      [tenantId]
    )
    const owner = r.rows[0]
    if (!owner) return
    const order = await controlPlanePool().query(
      `SELECT showcase_site_id FROM tenant_domain_orders WHERE tenant_id = $1 AND domain = $2 ORDER BY created_at DESC LIMIT 1`,
      [tenantId, notice.domain]
    )
    const m = await mailFor('email.owner.domain', { kind: 'owner', email: owner.email })
    const mail = compose(m, notice, order.rows[0]?.showcase_site_id ?? null)
    await sendDomainEmail({ email: owner.email, name: owner.name }, { ...mail, locale: m.locale })
  } catch (e: any) {
    console.warn('[domains] notice not sent', notice.kind, e?.message || e)
  }
}
