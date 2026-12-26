'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { ExternalLink } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useToast } from '@/contexts/ToastContext'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { Badge, ghostBtn, noteCls, primaryBtn, secondaryBtn } from '../onboard/ui'
import DomainSearch from '../_domains/DomainSearch'
import ContactFields from '../_domains/ContactFields'
import { contactText, EMPTY_CONTACT, fmtDate, inr, type DomainContact, type OwnerOrderView, type SearchResult } from '../_domains/types'
import { SkeletonRows } from './_components/Skeleton'
import { Reveal } from '../_ui/motion'
import FadeSwap from './domains/FadeSwap'
import StatusRail from './domains/StatusRail'
import { DANGER, ERROR_TEXT } from './domains/tones'
import Ltr from '@/components/ui/Ltr'

interface State {
  enabled: boolean
  orders: OwnerOrderView[]
  walletInr: number
  renewLeadDays: number
  renewCutoffDays: number
  contact: Partial<DomainContact>
  /** The store's country, when it is outside India. */
  country?: string
}

// Values are keys under controller.ecom.domains.
// i18n-keys: controller.ecom.domains.steps.*
// i18n-keys: controller.ecom.domains.hosts.*
// i18n-keys: controller.ecom.domains.status.*
// i18n-keys: controller.ecom.domains.contactProblem.*
const STEPS = ['paid', 'registered', 'dns', 'connected', 'https', 'live']
const HOST_KEY: Record<string, string> = {
  '': 'store',
  www: 'storeWww',
  admin: 'admin',
  invoice: 'invoices',
  quotation: 'quotations',
  purchaseorder: 'purchaseOrders',
  forms: 'reviewForms',
  business: 'b2b',
  vault: 'vault',
}
const POLLED = ['registering', 'configuring']
// DomainSearch is shared with onboarding, so its result rows are staggered from here.
const STAGGER_RESULTS =
  'motion-safe:[&_ul>li]:animate-[fade-in-up_450ms_ease-out_backwards] [&_ul>li:nth-child(2)]:[animation-delay:70ms] [&_ul>li:nth-child(3)]:[animation-delay:140ms] [&_ul>li:nth-child(4)]:[animation-delay:210ms] [&_ul>li:nth-child(5)]:[animation-delay:280ms] [&_ul>li:nth-child(n+6)]:[animation-delay:350ms]'

function stepIndex(o: OwnerOrderView): number {
  if (o.status === 'requested') return 0
  if (o.status === 'registering') return 1
  if (o.status === 'configuring') return ({ zone: 2, records: 2, routing: 3, certs: 4 } as Record<string, number>)[o.step ?? ''] ?? 2
  return STEPS.length
}

const STATUS_TONE: Record<string, 'sage' | 'peach' | 'red' | 'muted'> = {
  requested: 'peach',
  registering: 'peach',
  configuring: 'peach',
  active: 'sage',
  failed: 'red',
  cancelled: 'muted',
  expired: 'red',
}

/** Buy a domain through the platform: search, confirm, then watch it register and go live. With siteId, for that Showcase site. */
export default function DomainPurchase({ tenantId, tenantSlug, siteId }: { tenantId: string; tenantSlug: string; siteId?: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const mono = (chunks: React.ReactNode) => <span className="font-mono text-foreground">{chunks}</span>
  const { showToast } = useToast()
  const [s, setS] = useState<State | null>(null)
  const [picked, setPicked] = useState<SearchResult | null>(null)
  const [contact, setContact] = useState<DomainContact>(EMPTY_CONTACT)
  const [busy, setBusy] = useState<string | null>(null)
  const [openLog, setOpenLog] = useState<string | null>(null)
  const [searchKey, setSearchKey] = useState(0)
  const sRef = useRef<State | null>(null)
  sRef.current = s
  const reduce = useReducedMotion()

  const load = useCallback(async () => {
    const res = await fetch(`/api/ecom/domains/orders?tenantId=${tenantId}${siteId ? `&siteId=${siteId}` : ''}`)
    const data = await res.json().catch(() => null)
    if (res.ok && data) {
      setS(data)
      setContact(c => (c.email ? c : { ...EMPTY_CONTACT, ...data.contact }))
    }
  }, [tenantId, siteId])

  useEffect(() => {
    load()
  }, [load])

  const replace = (o: OwnerOrderView) => setS(prev => (prev ? { ...prev, orders: prev.orders.some(x => x.id === o.id) ? prev.orders.map(x => (x.id === o.id ? o : x)) : [o, ...prev.orders] } : prev))

  // While a domain registers and sets up, ask the server to move it along every few seconds.
  const inFlight = s?.orders.filter(o => POLLED.includes(o.status)).map(o => o.id).join(',') ?? ''
  useEffect(() => {
    if (!inFlight) return
    const timer = setInterval(async () => {
      for (const id of inFlight.split(',')) {
        const res = await fetch(`/api/ecom/domains/orders/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check' }) }).catch(() => null)
        const data = await res?.json().catch(() => null)
        if (data?.order) {
          const was = sRef.current?.orders.find(o => o.id === id)?.status
          replace(data.order)
          if (was !== data.order.status && ['active', 'failed'].includes(data.order.status)) load()
        }
      }
    }, 4000)
    return () => clearInterval(timer)
  }, [inFlight, load])

  async function act(o: OwnerOrderView, body: Record<string, unknown>, ok?: string) {
    setBusy(o.id)
    try {
      const res = await fetch(`/api/ecom/domains/orders/${o.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (data.order) replace(data.order)
      if (!res.ok) showToast(data.error || t('domains.somethingWrong'), 'error')
      else if (ok) showToast(ok, 'success')
      if (body.action === 'buy' || body.action === 'renew') load()
    } finally {
      setBusy(null)
    }
  }

  async function buy() {
    if (!picked) return
    const problem = contactText(contact, t, s?.country)
    if (problem) return showToast(problem, 'error')
    setBusy('buy')
    try {
      const res = await fetch('/api/ecom/domains/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, ...(siteId && { siteId }), domain: picked.domain, expectedPriceInr: picked.priceInr, contact }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.order) replace(data.order)
      if (!res.ok) {
        if (data.code === 'price_changed' && data.priceInr) setPicked({ ...picked, priceInr: data.priceInr })
        showToast(data.error || t('domains.buyError'), 'error')
        return
      }
      showToast(t('domains.paidRegistering', { domain: picked.domain }), 'success')
      setPicked(null)
      setSearchKey(k => k + 1)
      load()
    } catch {
      showToast(t('domains.networkError'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const walletHref = `/dashboard/wallet?tenant=${encodeURIComponent(tenantSlug)}`
  const hostLabel = (o: OwnerOrderView, host: string) => {
    const label = host === o.domain ? '' : host.split('.')[0]
    if (siteId && (label === '' || label === 'www')) return label ? t('domains.hosts.siteWww') : t('domains.hosts.site')
    return HOST_KEY[label] === undefined ? label : t(`domains.hosts.${HOST_KEY[label]}`)
  }

  return (
    <section data-card="" className="rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('domains.buy.title')}</h2>
      {siteId ? (
        <p className="mb-4 text-sm text-foreground-secondary">
          {t.rich('domains.buy.siteIntro', { mono })}
        </p>
      ) : (
        <p className="mb-4 text-sm text-foreground-secondary">
          {t.rich('domains.buy.storeIntro', { mono })}
        </p>
      )}

      {!s && <SkeletonRows rows={2} cols={3} />}
      {s && !s.enabled && <p className="text-sm text-foreground-muted">{t('domains.unavailable')}</p>}

      {s && s.orders.length > 0 && (
        <ul className="mb-5 space-y-3">
          {s.orders.map((o, i) => {
            const st = STATUS_TONE[o.status]
              ? { label: t(`domains.status.${o.status}`), tone: STATUS_TONE[o.status] }
              : { label: o.status, tone: 'muted' as const }
            const r = o.renewal
            const shortRenewal = r?.status === 'due' && r.last_error === 'wallet balance too low'
            return (
              <Reveal as="li" key={o.id} delay={i * 0.07} y={12}>
                <div data-list-card="" className="ecom-lift rounded-2xl border border-border-default bg-surface p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-all font-mono text-base text-foreground"><Ltr>{o.domain}</Ltr></span>
                    <FadeSwap id={o.status}>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </FadeSwap>
                    {o.status === 'active' && o.expires_at && (
                      <span className="ms-auto text-xs text-foreground-muted">
                        {t(o.auto_renew ? 'domains.renews' : 'domains.expires', { date: fmtDate(o.expires_at, locale, zone) })}
                        {o.auto_renew && o.renewalPriceInr ? ` · ${t('domains.perYear', { price: inr(o.renewalPriceInr) })}` : ''}
                      </span>
                    )}
                  </div>

                  {(POLLED.includes(o.status) || o.status === 'active') && (
                    <StatusRail className="mt-4" busy steps={STEPS.map(step => ({ id: step, label: t(`domains.steps.${step}`) }))} at={stepIndex(o)} />
                  )}
                  {(POLLED.includes(o.status) || o.status === 'requested') && o.events.length > 0 && (
                    <p className="mt-2 break-words text-xs text-foreground-secondary">{o.events[o.events.length - 1].message}</p>
                  )}

                  {o.status === 'requested' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-foreground-secondary">{t('domains.firstYear', { price: inr(o.price_inr) })}</span>
                      <button onClick={() => act(o, { action: 'buy' })} disabled={!!busy} className={primaryBtn}>
                        {busy === o.id ? t('domains.buying') : t('domains.buyNow', { price: inr(o.price_inr) })}
                      </button>
                      {s.walletInr < o.price_inr && (
                        <Link href={walletHref} className={secondaryBtn}>
                          {t('domains.topUpAmount', { amount: inr(o.price_inr - s.walletInr) })}
                        </Link>
                      )}
                      <button onClick={() => act(o, { action: 'cancel' }, t('domains.cancelledToast'))} disabled={!!busy} className={ghostBtn}>
                        {t('domains.cancel')}
                      </button>
                    </div>
                  )}

                  {o.status === 'active' && (
                    <div className="mt-3 space-y-3">
                      <ul className="space-y-1">
                        {o.hosts.map(h => (
                          <li key={h.host} className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
                            <span className="shrink-0 break-words text-xs text-foreground-muted sm:w-28">{hostLabel(o, h.host)}</span>
                            <a href={`https://${h.host}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 max-md:relative max-md:hit-44 font-mono text-xs text-foreground underline-offset-2 hover:underline">
                              <span className="min-w-0 break-all"><Ltr>{h.host}</Ltr></span> <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                            {!h.live && <span className="text-[10px] text-foreground-muted">{t('domains.issuingHttps')}</span>}
                          </li>
                        ))}
                      </ul>
                      {!siteId && <p className="break-words text-xs text-foreground-muted">{t('domains.adminCert', { slug: tenantSlug })}</p>}
                      {!o.contact_verified && (
                        <div className={`${noteCls} org-peach`}>
                          {t.rich('domains.confirmEmail', { email: o.contactEmail, b: chunks => <span className="break-all font-medium">{chunks}</span> })}
                        </div>
                      )}
                      {shortRenewal && (
                        <div className={`${noteCls} org-peach flex flex-wrap items-center gap-3`}>
                          <span className="min-w-0 grow basis-48">
                            {t('domains.renewalShort', { price: inr(r!.price_inr ?? 0), balance: inr(s.walletInr), days: String(s.renewCutoffDays), date: fmtDate(o.expires_at!, locale, zone) })}
                          </span>
                          <Link href={walletHref} className={secondaryBtn}>
                            {t('domains.topUp')}
                          </Link>
                          <button onClick={() => act(o, { action: 'renew' }, t('domains.renewalSubmitted'))} disabled={!!busy} className={primaryBtn}>
                            {t('domains.renewNow')}
                          </button>
                        </div>
                      )}
                      {r?.status === 'renewing' && <p className="text-xs text-foreground-secondary">{t('domains.renewing')}</p>}
                      {r?.status === 'lapsed' && <div className={`${noteCls} ${DANGER} break-words`}>{t('domains.notRenewed', { domain: o.domain, date: fmtDate(o.expires_at!, locale, zone) })}</div>}
                      <label className="flex items-start gap-2 text-sm text-foreground-secondary">
                        <input type="checkbox" className="mt-1 shrink-0" checked={o.auto_renew} disabled={!!busy || r?.status === 'lapsed'} onChange={e => act(o, { action: 'auto_renew', on: e.target.checked }, e.target.checked ? t('domains.autoRenewOn') : t('domains.autoRenewOff'))} />
                        {o.renewalPriceInr
                          ? t('domains.autoRenew', { price: inr(o.renewalPriceInr), days: String(s.renewLeadDays) })
                          : t('domains.autoRenewNoPrice', { days: String(s.renewLeadDays) })}
                      </label>
                    </div>
                  )}

                  {o.status === 'failed' && (
                    <p className="mt-2 break-words text-xs text-foreground-secondary">
                      {o.last_error}
                      {o.refunded_inr ? ` · ${t('domains.refunded', { amount: inr(o.refunded_inr) })}` : ''}
                    </p>
                  )}
                  {o.status === 'expired' && <p className="mt-2 text-xs text-foreground-secondary">{t(siteId ? 'domains.expiredSite' : 'domains.expiredStore')}</p>}

                  {o.events.length > 1 && (
                    <button onClick={() => setOpenLog(openLog === o.id ? null : o.id)} className="mt-2 text-xs text-foreground-muted underline-offset-2 hover:underline">
                      {openLog === o.id ? t('domains.hideActivity') : t('domains.showActivity')}
                    </button>
                  )}
                  {openLog === o.id && (
                    <ol className="mt-2 space-y-1 border-s border-border-default ps-3 text-xs text-foreground-secondary">
                      {[...o.events].reverse().map((e, i) => (
                        <li key={i} className={`break-words ${e.level === 'error' ? ERROR_TEXT : ''}`}>
                          <span className="text-foreground-muted">{new Date(e.at).toLocaleString(intlTag(locale), { dateStyle: 'medium', timeStyle: 'short', timeZone: zone })}</span> · {e.message}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </Reveal>
            )
          })}
        </ul>
      )}

      {s?.enabled && (
        <div className="space-y-5 max-md:space-y-4">
          <div className={STAGGER_RESULTS}>
            <DomainSearch key={searchKey} abroad={!!s.country} onPick={setPicked} picked={picked?.domain} pickLabel={t('domains.pickBuy')} />
          </div>
          {picked && (
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
              className="space-y-5 max-md:space-y-4 rounded-2xl border border-[color:var(--org-gold)] bg-surface p-4 sm:p-5"
            >
              <div>
                <div className="font-mono text-lg text-foreground break-all"><Ltr>{picked.domain}</Ltr></div>
                <ul className="mt-2 space-y-1 break-words text-sm text-foreground-secondary">
                  <li>
                    {t.rich('domains.priceFirstYear', { price: inr(picked.priceInr), balance: inr(s.walletInr), b: chunks => <span className="font-semibold text-foreground">{chunks}</span> })}
                  </li>
                  <li>{t('domains.renewsEveryYear', { price: inr(picked.renewalPriceInr) })}</li>
                  <li>
                    {t(siteId ? 'domains.includesSite' : 'domains.includesStore', { domain: picked.domain })}
                  </li>
                </ul>
              </div>
              <div>
                <h3 className="mb-3 text-sm font-semibold text-foreground">{t('domains.registrant')}</h3>
                <ContactFields value={contact} onChange={setContact} abroad={!!s.country} />
                <p className="mt-2 text-xs text-foreground-muted">{t('domains.registryEmail')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {s.walletInr < picked.priceInr ? (
                  <>
                    <span className="text-sm text-foreground-secondary">{t('domains.walletShort', { amount: inr(picked.priceInr - s.walletInr) })}</span>
                    <Link href={walletHref} className={primaryBtn}>
                      {t('domains.topUpWallet')}
                    </Link>
                  </>
                ) : (
                  // Wraps rather than truncates: the price is at the end of the label.
                  <button onClick={buy} disabled={busy === 'buy'} className={`${primaryBtn} ecom-sheen max-w-full`}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{busy === 'buy' ? t('domains.buying') : t('domains.buyDomain', { domain: picked.domain, price: inr(picked.priceInr) })}</span>
                  </button>
                )}
                <button onClick={() => setPicked(null)} className={ghostBtn}>
                  {t('domains.cancel')}
                </button>
              </div>
            </motion.div>
          )}
        </div>
      )}
    </section>
  )
}
