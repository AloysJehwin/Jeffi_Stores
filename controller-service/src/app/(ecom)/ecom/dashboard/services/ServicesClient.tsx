'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, Clock, FileText, Loader2, MessageSquare, XCircle } from 'lucide-react'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import type { KybItem } from '@controller/lib/kyb/requirements'
import { primaryBtn, secondaryBtn } from '../../onboard/ui'
import { Stagger, StaggerItem, Zari } from '../../_ui/motion'
import FadeSwap from '../domains/FadeSwap'
import { DANGER, ERROR_TEXT } from '../domains/tones'
import { DOCUMENT_POINT_KEYS, DOCUMENT_POINT_KEYS_ABROAD, InvoicePreview, MESSAGING_POINT_KEYS, WhatsAppPreview, rupees } from '../../_ui/service-previews'
import { kybCall } from '../business/api'
import { TodoList, owedCount, todoRows, type KybGate, type TodoRow } from '../business/KybChecklist'
import { useIndiaStore, useStoreCurrency } from '@controller/components/ecom/StoreRegion'

type Prices = { messages: Record<string, number>; documents: Record<string, number>; media: number }

// i18n-keys: controller.ecom.services.cards.*
// i18n-keys: controller.ecom.site.apiPoints.*
// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.shared.serviceStatus.*
const INFO = {
  messaging: { icon: MessageSquare, points: MESSAGING_POINT_KEYS, href: '/dashboard/messaging' },
  documents: { icon: FileText, points: DOCUMENT_POINT_KEYS, href: '/dashboard/documents' },
} as const

/**
 * One card per API service; `compact` is the Overview's version for services not yet live. A service is requested only
 * once its business verification (KYB) is complete; without `kyb` (the Overview) the cards load it themselves.
 */
export default function ServicesClient({ states, prices, compact = false, kyb: given }: { states: Record<ApiService, ServiceState>; prices: Prices; compact?: boolean; kyb?: KybGate | null }) {
  const services = (['messaging', 'documents'] as const).filter(s => !compact || states[s].status !== 'live')
  // undefined while loading; null when it couldn't be loaded (the request itself then says what is missing).
  const [fetched, setFetched] = useState<KybGate | null | undefined>(undefined)
  const load = given === undefined && services.some(s => states[s].status !== 'live')
  useEffect(() => {
    if (!load) return
    let live = true
    kybCall('/api/ecom/kyb').then(r => {
      if (live) setFetched(r.ok ? r.kyb : null)
    })
    return () => {
      live = false
    }
  }, [load])
  if (!services.length) return null
  const kyb = given !== undefined ? given : fetched
  return (
    <Stagger className={`grid grid-cols-1 gap-4 ${services.length > 1 ? 'lg:grid-cols-2' : ''}`}>
      {services.map(s => (
        <StaggerItem key={s} className="flex min-w-0">
          <ServiceCard service={s} state={states[s]} prices={prices} compact={compact} kyb={kyb} />
        </StaggerItem>
      ))}
    </Stagger>
  )
}

function ServiceCard({ service, state, prices, compact, kyb }: { service: ApiService; state: ServiceState; prices: Prices; compact: boolean; kyb: KybGate | null | undefined }) {
  const t = useTranslations('controller.ecom')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What the request answered was missing, when the KYB shown here was out of date.
  const [missing, setMissing] = useState<TodoRow[] | null>(null)
  const info = INFO[service]
  const Icon = info.icon
  const india = useIndiaStore()
  const currency = useStoreCurrency()
  const docsAbroad = service === 'documents' && !india
  const short = t(`shared.serviceName.${service}`)
  const priceRows: [string, number][] = service === 'messaging'
    ? [['WhatsApp', prices.messages.whatsapp], ['SMS', prices.messages.sms], [t('services.price.email'), prices.messages.email], [t('services.price.imageHosting'), prices.media]]
    : [[t('services.price.invoice'), prices.documents.invoice], [t('services.price.quotation'), prices.documents.quotation], [t('services.price.receipt'), prices.documents.receipt], [t('services.price.packingSlip'), prices.documents.packing_slip], [t('services.price.label'), prices.documents.label], [t('services.price.purchaseOrder'), prices.documents.purchase_order]]

  const requestable = state.status === 'off' || state.status === 'rejected'
  const gate = kyb?.services[service]
  const rows = missing ?? (kyb && gate && !gate.ready ? todoRows(gate.todo, kyb.items) : [])
  const blocked = rows.length > 0 && (requestable || state.status === 'pending')
  // Counted as the Business verification checklist counts it: documents still being checked aren't the owner's to do.
  const owed = owedCount(rows)
  const loadingKyb = kyb === undefined && requestable

  async function add() {
    setBusy(true); setError(null)
    const r = await fetch('/api/ecom/services/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ services: [service] }) })
    const d = await r.json().catch(() => ({}))
    if (r.status === 409 && d.code === 'kyb_required') {
      const miss: { item: KybItem; label: string; problem?: string }[] = d.missing?.[service] ?? []
      if (miss.length) setMissing(miss.map(m => ({ item: m.item, label: m.label, problem: m.problem })))
      else setError(d.error || t('services.verifyFirstError'))
      setBusy(false)
      return
    }
    if (!r.ok) { setError(d.message || d.error || t('services.addError')); setBusy(false); return }
    router.refresh()
  }

  return (
    <section className="ecom-lift relative flex w-full min-w-0 flex-col overflow-hidden rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6">
      <Zari className="absolute inset-x-8 top-0" />
      <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
        <div className="flex min-w-0 items-center gap-3">
          <span className="org-burgundy-bg inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-2 ring-[color:var(--org-gold)]"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-black text-foreground">{t(`services.cards.${service}.title`)}</h2>
            <p className="text-sm text-foreground-secondary">{docsAbroad ? t('services.cards.documents.blurbAbroad') : t(`services.cards.${service}.blurb`)}</p>
          </div>
        </div>
        <FadeSwap id={state.status} className="shrink-0">
          <StatusBadge state={state} />
        </FadeSwap>
      </div>

      {!compact && (
        <>
          <ul className="mt-5 space-y-2 text-sm text-foreground-secondary">
            {(docsAbroad ? DOCUMENT_POINT_KEYS_ABROAD : info.points).map(key => <li key={key} className="flex gap-2"><Check className="org-gold-text mt-0.5 h-4 w-4 shrink-0" />{t(key)}</li>)}
          </ul>
          <div className="mt-5 rounded-2xl max-md:rounded-xl org-sand p-4">{service === 'messaging' ? <WhatsAppPreview /> : <InvoicePreview currency={india ? undefined : currency} />}</div>
        </>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {priceRows.map(([label, n]) => (
          <span key={label} className="org-gold-soft inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-xs text-foreground">
            <b className="ecom-accent-text shrink-0 tabular-nums">{rupees(n)}</b>
            <span className="truncate" title={label}>{label}</span>
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-foreground-muted">{service === 'messaging' ? t('services.perSend') : t('services.perDocument')}</p>

      {state.status === 'rejected' && state.note && <p className="mt-4 break-words rounded-xl org-peach px-4 py-3 text-sm text-foreground">{state.note}</p>}

      {blocked && (
        <div className="mt-4 rounded-2xl max-md:rounded-xl org-peach px-4 py-3">
          <p className="text-sm font-semibold text-foreground">{state.status === 'pending' ? t('services.approveOnceVerified') : t('services.verifyFirst')}</p>
          {compact ? (
            <p className="mt-0.5 text-sm text-foreground-secondary">
              {!owed
                ? t('services.checkingDocs')
                : state.status === 'pending'
                  ? t('services.todoBeforeApproval', { count: owed })
                  : t('services.todoBeforeAdd', { count: owed, name: short })}
            </p>
          ) : (
            <>
              <p className="mt-0.5 text-sm text-foreground-secondary">{t('services.needsThese', { name: short })}</p>
              <TodoList rows={rows} service={service} className="mt-2" />
            </>
          )}
        </div>
      )}
      {error && <p className={`mt-4 break-words text-sm ${ERROR_TEXT}`}>{error}</p>}

      <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">
        {state.status === 'live' && <Link href={info.href} className={primaryBtn}>{t('services.open', { name: short })}</Link>}
        {blocked && <Link href={`/dashboard/business?for=${service}`} className={primaryBtn}>{t('services.verifyBusiness')}</Link>}
        {requestable && (
          <button
            type="button"
            onClick={add}
            disabled={busy || blocked || loadingKyb}
            title={blocked ? t('services.verifyBeforeAdd', { name: short }) : undefined}
            className={blocked ? secondaryBtn : primaryBtn}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {state.status === 'rejected' ? t('services.requestAgain') : t('services.add', { name: short })}
          </button>
        )}
        {state.status === 'pending' && !blocked && <span className="text-sm text-foreground-secondary">{t('services.reviewing', { reviewTime: t('shared.reviewTime') })}</span>}
        {compact && <Link href="/dashboard/services" className="max-md:relative max-md:hit-44 text-sm font-semibold ecom-accent-text hover:underline">{t('services.learnMore')}</Link>}
        {state.status !== 'off' && <Link href="/dashboard/api-keys" className="max-md:relative max-md:hit-44 text-sm font-semibold text-foreground-secondary hover:text-foreground">{t('services.apiKeys')}</Link>}
      </div>
    </section>
  )
}

function StatusBadge({ state }: { state: ServiceState }) {
  const t = useTranslations('controller.ecom')
  const map = {
    live: { cls: 'org-sage org-sage-text', Icon: null },
    pending: { cls: 'org-gold-soft text-foreground', Icon: Clock },
    rejected: { cls: DANGER, Icon: XCircle },
    off: { cls: 'org-sand text-foreground-secondary', Icon: null },
  }[state.status]
  const label = t(`shared.serviceStatus.${state.status}`)
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${map.cls}`}>
      {state.status === 'live' && <span aria-hidden className="ecom-live-dot shrink-0" />}
      {map.Icon && <map.Icon className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate" title={label}>{label}</span>
    </span>
  )
}
