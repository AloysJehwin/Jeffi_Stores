'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Bot, ChevronDown, Clock, CreditCard, History, Settings2, Truck, User } from 'lucide-react'
import { Card } from '@/components/admin/kit/layout'
import { Sheet } from '@/components/admin/kit/dialog'
import { StatusBadge } from '@/components/admin/kit/status'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { statusMap } from './status'
import { KIND_NOUN, VERB, fieldLabel, formatWhen, headline, showValue, textOf, timeAgo, type ShowFormat, type ShownValue } from '@/lib/admin/change-log-format'
import type { ChangeActor, ChangeItem, ChangePart, FieldChange } from '@/lib/admin/change-log'
import { useChangeLog, type ChangeLogState } from './useChangeLog'
import { auditSummaryText } from '@/lib/admin/audit-summary'

type Translator = ReturnType<typeof useTranslations>

/** Amounts, times and column names the store's way. */
function useShowFormat(): ShowFormat {
  const region = useStoreConfig().region
  return { currency: region?.currency, timeZone: region?.timeZone, country: region?.country, isIndia: region?.isIndia }
}

// A record's change log: who changed what, and when. One component in four shapes, so each view page
// can place it to fit: a card in the main column, a compact card in the aside, a collapsible section,
// or a bare list for a tab.

type Preset = 'order' | 'product'

const PRICE_STOCK = new Set(['price', 'selling_price', 'mrp', 'cost_price', 'stock_quantity', 'stock', 'gst_rate', 'discount_pct'])
const ORDER_STATUS_FIELDS = new Set(['status', 'payment_status', 'shipment_status'])

// id is the label's key under changeLog.chips.
const CHIPS: Record<Preset, { id: string; match?: (p: ChangePart) => boolean }[]> = {
  order: [
    { id: 'all' },
    { id: 'status', match: p => !p.child && (p.action === 'create' || p.changes.some(c => ORDER_STATUS_FIELDS.has(c.field))) },
    { id: 'items', match: p => p.entityType === 'order_items' },
  ],
  product: [
    { id: 'all' },
    { id: 'priceStock', match: p => p.changes.some(c => PRICE_STOCK.has(c.field)) },
    { id: 'variants', match: p => p.entityType === 'product_variants' || p.entityType === 'product_sub_variants' },
    { id: 'images', match: p => p.entityType === 'product_images' || p.entityType === 'variant_images' },
    { id: 'details', match: p => !p.child && !p.changes.some(c => PRICE_STOCK.has(c.field)) },
  ],
}

const SOURCE_ICON: Record<string, typeof Truck> = { Razorpay: CreditCard, Delhivery: Truck, 'Scheduled job': Clock, Assistant: Bot }

function ActorIcon({ actor, size = 'md' }: { actor: ChangeActor; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-5 h-5 text-[9px]' : 'w-7 h-7 text-[11px]'
  const icon = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'
  if (actor.kind === 'admin') {
    const initials = actor.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'A'
    return <span className={`${box} shrink-0 rounded-full bg-accent-500/15 text-accent-600 dark:text-accent-400 font-semibold flex items-center justify-center`}>{initials}</span>
  }
  const Icon = actor.kind === 'customer' ? User : actor.kind === 'source' ? (SOURCE_ICON[actor.name] ?? Settings2) : Settings2
  return (
    <span className={`${box} shrink-0 rounded-full bg-surface-secondary text-foreground-muted flex items-center justify-center`}>
      <Icon className={icon} />
    </span>
  )
}

function Value({ v, strike }: { v: ShownValue; strike?: boolean }) {
  const t = useTranslations('admin.core')
  const [open, setOpen] = useState(false)
  if (v.kind === 'empty') return <span className="text-foreground-muted">—</span>
  if (v.kind === 'status') return <span className={strike ? 'opacity-60' : ''}><StatusBadge status={v.status} map={statusMap(v.domain)} /></span>
  if (v.kind === 'image')
    return (
      <a href={v.url} target="_blank" rel="noopener noreferrer" className={`inline-block align-middle ${strike ? 'opacity-50' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={v.url} alt="" className="w-8 h-8 rounded object-cover border border-border-default" />
      </a>
    )
  if (v.kind === 'link')
    return (
      <a href={v.url} target="_blank" rel="noopener noreferrer" className="text-accent-600 hover:underline">
        {v.text}
      </a>
    )
  return (
    <span className={strike ? 'text-foreground-muted line-through decoration-foreground-muted/50' : 'text-foreground'}>
      {v.full && open ? <pre className="mt-1 whitespace-pre-wrap break-all text-[11px] font-mono">{v.full}</pre> : v.text}
      {v.full && (
        <button type="button" onClick={() => setOpen(o => !o)} className="ms-1 text-[11px] text-accent-600 hover:underline no-underline">
          {open ? t('changeLog.less') : t('changeLog.more')}
        </button>
      )}
    </span>
  )
}

function FieldRow({ entityType, c }: { entityType: string; c: FieldChange }) {
  const fmt = useShowFormat()
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs leading-relaxed">
      <span className="text-foreground-muted">{fieldLabel(c.field, fmt.isIndia)}:</span>
      <Value v={showValue(entityType, c.field, c.from, c.fromLabel, fmt)} strike />
      <span aria-hidden className="inline-block rtl:-scale-x-100 text-foreground-muted">→</span>
      <Value v={showValue(entityType, c.field, c.to, c.toLabel, fmt)} />
    </span>
  )
}

/** One line for the compact card: "Status → Shipped", else the headline. */
function lineOf(t: Translator, item: ChangeItem, noun: string, fmt: ShowFormat): string {
  if (!item.summary) return headline(item, noun, fmt.isIndia)
  const parent = item.parts.find(p => !p.child)
  return auditSummaryText(t, { action: parent?.action ?? 'update', entity_type: parent?.entityType ?? '', summary: item.summary, metadata: item.i18n ? { i18n: item.i18n } : null })
}

function oneLine(t: Translator, item: ChangeItem, noun: string, fmt: ShowFormat): ReactNode {
  const parent = item.parts.find(p => !p.child)
  if (!item.summary && parent?.action === 'update' && parent.changes.length) {
    const c = parent.changes[0]
    const more = parent.changes.length - 1 + item.parts.length - 1
    const to = showValue(parent.entityType, c.field, c.to, c.toLabel, fmt)
    const text = to.kind === 'status' ? (statusMap(to.domain)?.[to.status]?.label ?? textOf(to)) : textOf(to)
    return (
      <>
        {fieldLabel(c.field, fmt.isIndia)} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span> {text}
        {more > 0 ? ` +${more}` : ''}
      </>
    )
  }
  const h = lineOf(t, item, noun, fmt)
  return h.charAt(0).toUpperCase() + h.slice(1)
}

const SHOW_FIELDS = 6

// One row per change, spreadsheet-style: who · when · what, with the field changes inline.
export function ChangeEntry({ item, noun }: { item: ChangeItem; noun: string; last?: boolean }) {
  const t = useTranslations('admin.core')
  const fmt = useShowFormat()
  const [all, setAll] = useState(false)
  const parent = item.parts.find(p => !p.child)
  const children = item.parts.filter(p => p.child)
  const rows: ReactNode[] = []
  for (const c of parent?.action === 'update' ? parent.changes : []) rows.push(<FieldRow key={`p-${c.field}`} entityType={parent!.entityType} c={c} />)
  for (const p of children) {
    rows.push(
      <span key={`c-${p.entityType}-${p.entityId}-${p.action}`} className="inline-flex flex-wrap items-center gap-x-1 text-xs">
        <span className="text-foreground-muted">{p.child!.label}</span>
        {p.child!.name && <span className="text-foreground">“{p.child!.name}”</span>}
        {p.action !== 'update' && <span className="text-[10px] uppercase tracking-wide text-foreground-muted">{VERB[p.action] ?? p.action}</span>}
        {p.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image} alt="" className="w-5 h-5 rounded object-cover border border-border-default" />
        )}
        {p.action === 'update' &&
          p.changes.map(c => <FieldRow key={c.field} entityType={p.entityType} c={c} />)}
      </span>
    )
  }
  const shown = all ? rows : rows.slice(0, SHOW_FIELDS)
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 border-b border-border-default last:border-0 sm:grid sm:grid-cols-[minmax(0,10rem)_5.5rem_minmax(0,1fr)]">
      <span className="flex items-center gap-1.5 min-w-0">
        <ActorIcon actor={item.actor} size="sm" />
        <span title={item.actor.name} className="text-xs font-medium text-foreground truncate">{item.actor.name}</span>
      </span>
      <span className="text-xs text-foreground-muted whitespace-nowrap sm:pt-0.5" title={`${formatWhen(item.at, false, fmt.timeZone, fmt.country)}${item.ip ? ` · ${item.ip}` : ''}`}>
        {timeAgo(item.at, fmt.timeZone, fmt.country)}
      </span>
      <div className="basis-full sm:basis-auto min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
        {rows.length === 0 || !parent || parent.action !== 'update' ? (
          <span className="text-xs text-foreground-secondary break-words">{lineOf(t, item, noun, fmt)}</span>
        ) : null}
        {shown}
        {rows.length > SHOW_FIELDS && (
          <button type="button" onClick={() => setAll(a => !a)} className="text-[11px] text-accent-600 hover:underline">
            {all ? t('changeLog.showLess') : t('changeLog.hiddenCount', { count: rows.length - SHOW_FIELDS })}
          </button>
        )}
      </div>
    </li>
  )
}

function filterItems(items: ChangeItem[], match?: (p: ChangePart) => boolean): ChangeItem[] {
  if (!match) return items
  return items.flatMap(i => {
    const parts = i.parts.filter(match)
    const whole = parts.length === i.parts.length
    return parts.length ? [{ ...i, parts, summary: whole ? i.summary : null, i18n: whole ? i.i18n : undefined }] : []
  })
}

function States({ log, empty }: { log: ChangeLogState; empty: boolean }) {
  const t = useTranslations('admin.core')
  if (log.loading) return <p className="text-xs text-foreground-muted py-2">{t('changeLog.loadingChanges')}</p>
  if (log.error && empty)
    return (
      <p className="text-xs text-foreground-muted py-2">
        {t('changeLog.loadFailed')}{' '}
        <button type="button" onClick={log.reload} className="text-accent-600 hover:underline">
          {t('changeLog.retry')}
        </button>
      </p>
    )
  if (empty) return <p className="text-xs text-foreground-muted py-2">{t('changeLog.none')}</p>
  return null
}

/** The list itself: entries, then "Show more" over what's loaded and then the next page. */
function ChangeList({ log, noun, preset, step = 10 }: { log: ChangeLogState; noun: string; preset?: Preset; step?: number }) {
  const t = useTranslations('admin.core')
  const [chip, setChip] = useState(0)
  const [visible, setVisible] = useState(step)
  const chips = preset ? CHIPS[preset] : null
  const items = useMemo(() => filterItems(log.items, chips?.[chip]?.match), [log.items, chips, chip])
  const shown = items.slice(0, visible)
  const more = items.length > visible || log.hasMore
  return (
    <div>
      {chips && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {chips.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setChip(i)
                setVisible(step)
              }}
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors max-md:relative max-md:hit-44 ${
                i === chip ? 'border-accent-500 bg-accent-500/10 text-accent-700 dark:text-accent-300' : 'border-border-default text-foreground-muted hover:text-foreground'
              }`}
            >
              {t(`changeLog.chips.${c.id}`) /* i18n-keys: admin.core.changeLog.chips.* */}
            </button>
          ))}
        </div>
      )}
      <States log={log} empty={!items.length} />
      {!log.loading && shown.length > 0 && (
        <ul>
          {shown.map(i => (
            <ChangeEntry key={i.id} item={i} noun={noun} />
          ))}
        </ul>
      )}
      {!log.loading && more && (
        <button
          type="button"
          disabled={log.loadingMore}
          onClick={() => {
            setVisible(v => v + step)
            if (items.length <= visible + step) log.loadMore()
          }}
          className="mt-3 text-xs text-accent-600 hover:underline disabled:opacity-50"
        >
          {log.loadingMore ? t('changeLog.loading') : t('changeLog.showMore')}
        </button>
      )}
    </div>
  )
}

interface ChangeLogProps {
  kind: string
  id: string
  /** card: main column · compact: aside, opens the full log in a sheet · collapsible: closed until opened · plain: no chrome */
  variant?: 'card' | 'compact' | 'collapsible' | 'plain'
  title?: string
  /** filter chips for this kind of record */
  preset?: Preset
  /** the record's updated_at, so the log refreshes after the page saves */
  version?: unknown
}

export default function ChangeLog({ kind, id, variant = 'card', title, preset, version }: ChangeLogProps) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState(false)
  const log = useChangeLog(kind, id, { version, enabled: (variant !== 'collapsible' && variant !== 'card') || open })
  const noun = KIND_NOUN[kind] ?? 'record'
  const fmt = useShowFormat()

  if (variant === 'plain') return <ChangeList log={log} noun={noun} preset={preset} />

  // In the main column the log is secondary detail: start closed. The aside's compact card stays as is.
  if (variant === 'collapsible' || variant === 'card')
    return (
      <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="w-full flex items-center justify-between gap-2 px-4 sm:px-5 py-3 text-start hover:bg-surface-secondary/40 transition-colors"
        >
          <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-foreground">
            <History className="w-4 h-4 shrink-0 text-foreground-muted" />
            {title ?? t('changeLog.title')}
            {variant === 'card' && <span className="font-normal text-xs text-foreground-muted">{t('changeLog.subtitle')}</span>}
          </span>
          <ChevronDown className={`w-4 h-4 shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-border-default">
            <ChangeList log={log} noun={noun} preset={preset} />
          </div>
        )}
      </div>
    )

  if (variant === 'compact') {
    const recent = log.items.slice(0, 4)
    return (
      <Card
        title={title ?? t('changeLog.recent')}
        action={
          (log.items.length > 4 || log.hasMore) && (
            <button type="button" onClick={() => setSheet(true)} className="text-xs text-accent-600 hover:underline">
              {tc('actions.viewAll')}
            </button>
          )
        }
      >
        <States log={log} empty={!log.items.length} />
        {!log.loading && recent.length > 0 && (
          <ul className="space-y-2.5">
            {recent.map(i => (
              <li key={i.id} className="flex items-start gap-2 min-w-0">
                <ActorIcon actor={i.actor} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-foreground break-words">{oneLine(t, i, noun, fmt)}</p>
                  <p className="text-[11px] text-foreground-muted truncate" title={`${i.actor.name} · ${formatWhen(i.at, false, fmt.timeZone, fmt.country)}`}>
                    {i.actor.name} · {timeAgo(i.at, fmt.timeZone, fmt.country)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!log.loading && log.items.length > 0 && log.items.length <= 4 && !log.hasMore && (
          <button type="button" onClick={() => setSheet(true)} className="mt-3 text-xs text-accent-600 hover:underline max-md:relative max-md:hit-44">
            {t('changeLog.details')}
          </button>
        )}
        <Sheet open={sheet} onClose={() => setSheet(false)} title={title ?? t('changeLog.title')} description={t('changeLog.subtitle')}>
          <ChangeList log={log} noun={noun} preset={preset} />
        </Sheet>
      </Card>
    )
  }

  return null
}
