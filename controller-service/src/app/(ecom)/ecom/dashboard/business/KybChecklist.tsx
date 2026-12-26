'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { Check, ChevronRight, Loader2 } from 'lucide-react'
import { ITEM_LABEL, type ItemState, type ItemStatus, type KybItem, type KybService } from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import type { ServiceState } from '@controller/lib/ecom/service-states'
import { Badge } from '../../onboard/ui'
import { Zari } from '../../_ui/motion'

// What a service still needs from the owner, shared by the Business verification page and the Services cards.
// Each row links to where it is fixed.

type Tone = 'sage' | 'peach' | 'red' | 'muted'

export type KybGate = Pick<KybView, 'services' | 'items'>

export interface TodoRow {
  item: KybItem
  label: string
  problem?: string
  state?: ItemState
}

export const todoRows = (todo: KybItem[], items: Partial<Record<KybItem, ItemStatus>>): TodoRow[] =>
  todo.map(item => ({ item, label: ITEM_LABEL[item] ?? item, problem: items[item]?.problem, state: items[item]?.state }))

/** An item state's badge colour; its label is `business.badge.<state>`. */
export const ITEM_TONE: Record<ItemState, Tone | null> = {
  missing: 'peach',
  invalid: 'red',
  checking: 'muted',
  review: 'peach',
  complete: 'sage',
  approved: 'sage',
  rejected: 'red',
  not_needed: null,
}

const ANCHOR: Partial<Record<KybItem, string>> = { registration: 'gst', messaging_use: 'messaging' }

/** The payout account and licences have pages of their own; the rest are sections of the Business verification page. */
export function itemHref(item: KybItem, service?: string | null, local = false) {
  if (item === 'bank') return '/dashboard/payouts'
  if (item === 'licences') return '/dashboard/licences'
  const hash = `#kyb-${ANCHOR[item] ?? item}`
  return local ? hash : `/dashboard/business${service ? `?for=${service}` : ''}${hash}`
}

// i18n-keys: controller.ecom.business.items.*
export function TodoList({ rows, service, local = false, className = '' }: { rows: TodoRow[]; service?: string | null; local?: boolean; className?: string }) {
  const t = useTranslations('controller.ecom')
  const cls = 'group -mx-2 flex items-start gap-2 rounded-lg px-2 py-1.5 max-md:py-2 text-sm ecom-hover ecom-focus'
  return (
    <ul className={`space-y-0.5 ${className}`}>
      {rows.map(r => {
        const href = itemHref(r.item, service, local)
        const checking = r.state === 'checking'
        const body = (
          <>
            {checking ? (
              <Loader2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-foreground-muted" />
            ) : (
              <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--org-terracotta)]" />
            )}
            <span className="min-w-0 flex-1 break-words">
              <span className="font-semibold text-foreground">{ITEM_LABEL[r.item] ? t(`business.items.${r.item}`) : r.label}</span>
              <span className="text-foreground-secondary">{checking ? t('business.checklist.checkingSuffix') : r.problem ? `: ${r.problem}` : ''}</span>
            </span>
            <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted group-hover:text-foreground" />
          </>
        )
        return (
          <li key={r.item}>
            {href.startsWith('#') ? (
              <a href={href} className={cls}>
                {body}
              </a>
            ) : (
              <Link href={href} className={cls}>
                {body}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** What the owner still owes a service: its open items, less the documents still being checked. */
export const owedCount = (rows: TodoRow[]) => rows.filter(r => r.state !== 'checking').length

type Phase = ServiceState['status']

const APPROVAL_TONE: Record<Phase, Tone> = { off: 'muted', pending: 'peach', rejected: 'red', live: 'sage' }
const DONE: ItemState[] = ['review', 'complete', 'approved']

/** One part a service needs, linked to where it is filled in: done, being checked, or still to do. */
// i18n-keys: controller.ecom.business.items.*, controller.ecom.business.badge.*
function Part({ item, status }: { item: KybItem; status?: ItemStatus }) {
  const t = useTranslations('controller.ecom')
  const state = status?.state ?? 'missing'
  const done = DONE.includes(state)
  const href = itemHref(item, null, true)
  const said = ITEM_TONE[state] ? t(`business.badge.${state}`) : undefined
  const cls = `inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full px-3 text-xs font-medium ecom-focus max-md:min-h-control ${done ? 'org-sage org-sage-text' : 'border border-border-default text-foreground ecom-hover'}`
  const body = (
    <>
      {done ? (
        <Check aria-hidden className="h-3.5 w-3.5 shrink-0" />
      ) : state === 'checking' ? (
        <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin text-foreground-muted" />
      ) : (
        <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--org-terracotta)]" />
      )}
      <span className="truncate">{ITEM_LABEL[item] ? t(`business.items.${item}`) : item}</span>
      {said && <span className="sr-only">: {said}</span>}
    </>
  )
  return href.startsWith('#') ? (
    <a href={href} title={said} className={cls}>
      {body}
    </a>
  ) : (
    <Link href={href} title={said} className={cls}>
      {body}
    </Link>
  )
}

// i18n-keys: controller.ecom.business.serviceLabel.*, controller.ecom.shared.serviceStatus.*
function ServiceRow({ service, kyb, order }: { service: KybService; kyb: KybGate; order: number }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const st = kyb.services[service]
  const api = service === 'messaging' || service === 'documents'
  // As the Services page has it (lib/ecom/service-states.ts): a request not yet approved first, then whether it is on.
  const phase: Phase = !api ? 'live' : st.approval === 'pending' ? 'pending' : st.approval === 'rejected' ? 'rejected' : st.active ? 'live' : 'off'
  const canRequest = api && (phase === 'off' || phase === 'rejected')
  const owed = owedCount(todoRows(st.todo, kyb.items))
  const parts = st.required.filter(i => kyb.items[i]?.state !== 'not_needed')
  const badge: { label: string; tone: Tone } = st.verified
    ? { label: t('business.badge.approved'), tone: 'sage' }
    : st.ready
      ? { label: t('business.badge.review'), tone: 'peach' }
      : owed
        ? { label: t('business.checklist.toDo', { count: owed }), tone: 'red' }
        : { label: t('business.badge.checking'), tone: 'muted' }
  const name = t(`business.serviceLabel.${service}`)
  const said = !st.ready
    ? !owed
      ? t('business.checklist.said.checking')
      : phase === 'pending'
        ? t('business.checklist.said.approveAfter')
        : canRequest
          ? t('business.checklist.said.completeThenRequest')
          : service === 'store'
            ? t('business.checklist.said.storeNeeds')
            : t('business.checklist.said.onNotVerified')
    : st.verified
      ? phase === 'pending'
        ? t('business.checklist.said.verifiedSwitchOn')
        : canRequest
          ? t('business.checklist.said.verifiedRequest')
          : t('business.checklist.said.verified')
      : phase === 'pending'
        ? t('business.checklist.said.jeffiReviews')
        : canRequest
          ? t('business.checklist.said.inRequest')
          : t('business.checklist.said.reviewerChecking')
  return (
    <motion.li data-list-card="" className="ecom-lift min-w-0 rounded-2xl border border-border-default bg-surface p-4"
      initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.1 + order * 0.12 }}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{name}</h3>
          <p className="mt-0.5 text-sm text-foreground-secondary">{said}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {api && <Badge tone={APPROVAL_TONE[phase]}>{t(`shared.serviceStatus.${phase}`)}</Badge>}
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </div>
      </div>
      {parts.length > 0 && (
        <ul aria-label={t('business.checklist.needs', { service: name })} className="mt-3 flex flex-wrap gap-2">
          {parts.map(i => (
            <li key={i} className="max-w-full">
              <Part item={i} status={kyb.items[i]} />
            </li>
          ))}
        </ul>
      )}
      {st.ready && canRequest && (
        <Link href="/dashboard/services" className="mt-3 inline-flex min-h-11 items-center rounded-full text-sm font-semibold ecom-accent-text hover:underline ecom-focus">
          {t('business.checklist.requestOnServices')}
        </Link>
      )}
    </motion.li>
  )
}

/** The page's one checklist: per service, the parts it needs (each linked to its section below) and which are done. */
export function VerificationChecklist({ kyb, services, showcase = false }: { kyb: KybGate; services: KybService[]; showcase?: boolean }) {
  const t = useTranslations('controller.ecom')
  return (
    <section aria-labelledby="kyb-checklist-title" data-card="" className="overflow-hidden rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6">
      <Zari className="-mx-5 -mt-5 mb-5 max-md:-mx-4 max-md:-mt-4 sm:-mx-6 sm:-mt-6" />
      <h2 id="kyb-checklist-title" className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
        {t('business.checklist.title')}
      </h2>
      <p className="mb-4 mt-2 max-w-2xl text-sm text-foreground-secondary">
        {t('business.checklist.intro')}{showcase && <> {t('business.checklist.showcaseNone')}</>}
      </p>
      <ul className="grid grid-cols-1 gap-3">
        {services.map((s, i) => (
          <ServiceRow key={s} service={s} kyb={kyb} order={i} />
        ))}
      </ul>
    </section>
  )
}
