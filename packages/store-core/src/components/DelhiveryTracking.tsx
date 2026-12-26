'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { type ShipmentStatus, SHIPMENT_STATUS_LABELS, isShipmentStatus, shipmentStatusToStep, shipmentStatusToReverseStep } from '@/lib/shipping/shipment-status'
import { DeliveryPromise } from '@/components/shared/DeliverySpeed'

type Scan = {
  date: string | null
  location: string | null
  activity: string | null
  instructions: string | null
  /** A ShipmentStatus on an own-carrier update, shown in the reader's language. */
  status?: string | null
}

type TrackingData = {
  awb: string
  status: string | null
  statusType: string | null
  shipmentStatus: ShipmentStatus | null
  statusDateTime: string | null
  pickUpDate: string | null
  expectedDelivery: string | null
  origin: string | null
  destination: string | null
  scans: Scan[]
  orderType?: string | null
  reverseInTransit?: boolean
  destReceiveDate?: string | null
  returnedDate?: string | null
  // Delivery cost breakdown
  quotedWeightKg?: number | null
  chargedWeightKg?: number | null
  shippingAmount?: number | null
  extraCharge?: number | null
  billedAmount?: number | null
  chargedAmount?: number | null // billedAmount × the shipping margin: what the store's wallet was charged
  billedAt?: string | null
  freightCharge?: number | null
  codCharge?: number | null
  odaCharge?: number | null
  instructions?: string | null
  // An own-carrier shipment the store tracks by hand: its carrier and the carrier's tracking page.
  manual?: boolean
  carrier?: string | null
  trackingUrl?: string | null
}

const EXCEPTION_TYPES = new Set(['UD', 'NDR', 'HOLD', 'LOST', 'MIS'])

const DATE_ONLY: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' }
const DATE_TIME: Intl.DateTimeFormatOptions = { ...DATE_ONLY, hour: 'numeric', minute: '2-digit', second: '2-digit' }

function resolveDisplayType(statusType: string | null, scans: Scan[]): string | null {
  const type = statusType?.toUpperCase() ?? ''

  const staleCreated = type === 'PP' || type === 'MF'
  if (!EXCEPTION_TYPES.has(type) && !staleCreated) return statusType

  for (let i = 0; i < scans.length; i++) {
    const activity = (scans[i]?.activity ?? '').toLowerCase()
    if (activity.includes('delivered') && !activity.includes('out for')) return 'DL'
    if (activity.includes('out for delivery')) return 'OD'
    if (
      activity.includes('rto delivered') ||
      activity.includes('return delivered') ||
      activity.includes('returned to origin')
    )
      return 'RTO-DL'
    if (activity.includes('out for return')) return 'RTO-OT'
    if (activity.includes('return in transit') || activity.includes('in return transit')) return 'RTO-IT'
    if (activity.includes('rto initiated') || activity.includes('return initiated')) return 'RTO'
    if (activity.includes('in transit') || activity === 'transit') return 'IT'
    if (activity.includes('picked up') || activity.includes('shipment picked') || activity.includes('pickup'))
      return 'PU'
    if (activity === 'manifested' || activity.includes('manifest')) return 'MF'
  }
  return statusType
}

// Derive a display type code from the DB shipment_status when live statusType is unavailable
function shipmentStatusToDisplayType(s: ShipmentStatus | null): string | null {
  switch (s) {
    case 'created':
      return 'PP'
    case 'picked_up':
      return 'PU'
    case 'in_transit':
      return 'IT'
    case 'out_for_delivery':
      return 'OD'
    case 'delivery_attempted':
      return 'NDR'
    case 'delivered':
      return 'DL'
    case 'rto_initiated':
      return 'RTO'
    case 'rto_in_transit':
      return 'RTO-IT'
    case 'rto_out_for_return':
      return 'RTO-OT'
    case 'rto_delivered':
      return 'RTO-DL'
    default:
      return null
  }
}

function statusBadge(type: string | null) {
  switch (type?.toUpperCase()) {
    case 'DL':
      return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
    case 'OT':
    case 'OD':
    case 'DISPATCHED':
      return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
    case 'IT':
    case 'PU':
      return 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300'
    case 'NDR':
      return 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300'
    case 'RTO':
    case 'RTO-IT':
    case 'RTO-OT':
    case 'RTO-DL':
      return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
    case 'HOLD':
    case 'MIS':
    case 'LOST':
      return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
    default:
      return 'bg-surface-secondary text-foreground-secondary'
  }
}

const STATUS_KEYS: Record<string, string> = {
  PP: 'shipmentCreated',
  MF: 'shipmentCreated',
  PU: 'pickedUp',
  IT: 'inTransit',
  OT: 'outForDelivery',
  OD: 'outForDelivery',
  DISPATCHED: 'outForDelivery',
  DL: 'delivered',
  NDR: 'deliveryAttempted',
  RTO: 'returnInitiated',
  'RTO-IT': 'returningToOrigin',
  'RTO-OT': 'outForReturn',
  'RTO-DL': 'returnedToOrigin',
  HOLD: 'onHold',
  MIS: 'misrouted',
  LOST: 'lost',
}

const TIMELINE_STEPS: { key: string; label: string }[] = [
  { key: 'created', label: 'shipmentCreated' },
  { key: 'picked_up', label: 'pickedUp' },
  { key: 'in_transit', label: 'inTransit' },
  { key: 'out', label: 'outForDelivery' },
  { key: 'delivered', label: 'delivered' },
]

const REVERSE_TIMELINE_STEPS: { key: string; label: string }[] = [
  { key: 'created', label: 'pickupScheduled' },
  { key: 'picked_up', label: 'pickedUp' },
  { key: 'in_transit', label: 'inTransit' },
  { key: 'out', label: 'outForReturn' },
  { key: 'delivered', label: 'received' },
]

function HorizontalTimeline({ tracking }: { tracking: TrackingData }) {
  const t = useTranslations('checkout')
  const isReverse = tracking.orderType === 'Pickup' || tracking.reverseInTransit === true
  const activeStep = isReverse
    ? shipmentStatusToReverseStep(tracking.shipmentStatus)
    : shipmentStatusToStep(tracking.shipmentStatus)
  const steps = isReverse ? REVERSE_TIMELINE_STEPS : TIMELINE_STEPS

  return (
    <div className="w-full overflow-x-auto pb-1">
      <div className="flex items-start min-w-[480px]">
        {steps.map((step, i) => {
          const done = i < activeStep
          const current = i === activeStep
          return (
            <div key={step.key} className="flex-1 flex flex-col items-center relative">
              {i > 0 && (
                <div
                  className={`absolute start-0 top-3.5 h-0.5 w-1/2 ${done || current ? 'bg-accent-500' : 'bg-border-default'}`}
                />
              )}
              {i < steps.length - 1 && (
                <div
                  className={`absolute end-0 top-3.5 h-0.5 w-1/2 ${done ? 'bg-accent-500' : 'bg-border-default'}`}
                />
              )}
              <div
                className={`relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${
                  done
                    ? 'bg-accent-500 border-accent-500'
                    : current
                      ? 'bg-white dark:bg-surface-elevated border-accent-500'
                      : 'bg-surface border-border-default'
                }`}
              >
                {done ? (
                  <svg
                    className="w-3.5 h-3.5 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={3}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <div className={`w-2.5 h-2.5 rounded-full ${current ? 'bg-accent-500' : 'bg-border-default'}`} />
                )}
              </div>
              <p
                className={`mt-2 text-xs text-center leading-tight px-1 ${
                  current
                    ? 'text-accent-500 font-semibold'
                    : done
                      ? 'text-foreground font-medium'
                      : 'text-foreground-muted'
                }`}
              >
                {/* i18n-keys: checkout.tracking.status.* */}
                {t(`tracking.status.${step.label}`)}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ScanHistoryModal({ scans, onClose }: { scans: Scan[]; onClose: () => void }) {
  const t = useTranslations('checkout')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />
      <div
        className="relative bg-surface-elevated w-full sm:max-w-lg sm:rounded-xl rounded-t-xl shadow-2xl max-h-[80vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-default shrink-0">
          <h3 className="font-semibold text-foreground text-base">{t('tracking.history')}</h3>
          <button
            onClick={onClose}
            aria-label={tc('actions.close')}
            className="w-control h-control rounded-full flex items-center justify-center hover:bg-surface transition-colors text-foreground-muted hover:text-foreground"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto p-5">
          <div className="border-s-2 border-border-default ms-2 space-y-0">
            {scans.map((scan, i) => (
              <div key={i} className="relative ps-4 pb-4">
                <div
                  className={`absolute -start-[5px] top-1.5 w-2 h-2 rounded-full ${i === 0 ? 'bg-accent-500' : 'bg-border-default'}`}
                />
                <p className="text-xs text-foreground-muted">
                  {scan.date ? fmt.date(scan.date, DATE_TIME) : '—'}
                </p>
                <p className="text-sm text-foreground font-medium">
                  {/* i18n-keys: checkout.tracking.status.* */}
                  {(isShipmentStatus(scan.status) ? t(`tracking.status.${SHIPMENT_STATUS_LABELS[scan.status].key}`) : scan.activity) || '—'}
                </p>
                {scan.location && <p className="text-xs text-foreground-secondary">{scan.location}</p>}
                {scan.instructions && <p dir="auto" className="text-xs text-foreground-muted italic">{scan.instructions}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function DelhiveryTracking({
  orderId,
  apiBase = '/api/orders',
  variant = 'default',
  trackPath = 'track',
  headers: extraHeaders,
  promise,
}: {
  orderId: string
  apiBase?: string
  variant?: 'default' | 'admin'
  trackPath?: string
  headers?: Record<string, string>
  /** A same-day / next-day order's promise, shown beside the courier's own date. */
  promise?: { speed?: string | null; at: string } | null
}) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const [tracking, setTracking] = useState<TrackingData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [statusSynced, setStatusSynced] = useState<string | null>(null)

  const loadTracking = (refresh = false) => {
    const url = `${apiBase}/${orderId}/${trackPath}${refresh ? '?refresh=1' : ''}`
    if (refresh) setRefreshing(true)
    else setLoading(true)
    fetch(url, extraHeaders ? { headers: extraHeaders } : undefined)
      .then(r => r.json())
      .then(d => {
        if (d.error) setError(d.error)
        else {
          setTracking(d.tracking)
          if (d.statusSynced && d.syncedTo) setStatusSynced(d.syncedTo)
        }
      })
      .catch(() => setError(t('tracking.loadFailed')))
      .finally(() => {
        setLoading(false)
        setRefreshing(false)
      })
  }

  useEffect(() => {
    loadTracking()
  }, [orderId, apiBase])

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-foreground-secondary py-2">
        <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        {t('tracking.loading')}
      </div>
    )
  }

  if (error || !tracking) {
    return <p className="text-sm text-foreground-muted py-1">{error || t('tracking.unavailable')}</p>
  }

  const resolvedFromApi = tracking.statusType ? resolveDisplayType(tracking.statusType, tracking.scans) : null
  const resolvedFromDb = shipmentStatusToDisplayType(tracking.shipmentStatus)
  // If the DB shipment_status is more advanced than what the live API returned
  // (e.g. Delhivery returns PP/MF but we already know it's in_transit), prefer the DB value
  const DISPLAY_RANK: Record<string, number> = {
    PP: 1,
    MF: 1,
    PU: 2,
    IT: 3,
    OT: 4,
    OD: 4,
    NDR: 5,
    DL: 6,
    RTO: 7,
    'RTO-IT': 8,
    'RTO-OT': 9,
    'RTO-DL': 10,
  }
  const apiRank = DISPLAY_RANK[resolvedFromApi?.toUpperCase() ?? ''] ?? 0
  const dbRank = DISPLAY_RANK[resolvedFromDb?.toUpperCase() ?? ''] ?? 0
  const displayType = dbRank > apiRank ? resolvedFromDb : (resolvedFromApi ?? resolvedFromDb)
  const latestScan = tracking.scans?.[0]
  const isException = ['RTO', 'RTO-IT', 'RTO-OT', 'RTO-DL', 'NDR', 'HOLD', 'LOST', 'MIS'].includes(
    displayType?.toUpperCase() ?? ''
  )
  // i18n-keys: checkout.tracking.status.*
  const statusKey = STATUS_KEYS[displayType?.toUpperCase() ?? '']
  const statusLabel = statusKey ? t(`tracking.status.${statusKey}`) : displayType || t('tracking.status.inProgress')
  const bold = (chunks: ReactNode) => <span className="font-semibold">{chunks}</span>
  const value = (chunks: ReactNode) => <span className="text-foreground">{chunks}</span>
  const awb = t.rich('tracking.awb', {
    v: chunks => <span className="font-mono text-foreground">{chunks}</span>,
    number: tracking.awb,
  })
  // Own carrier: the carrier, and the number linked to the carrier's tracking page.
  const link = tracking.manual && tracking.trackingUrl && /^https?:\/\//i.test(tracking.trackingUrl) ? tracking.trackingUrl : null
  const shipmentRef = tracking.manual ? (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      {tracking.carrier && <span>{t.rich('tracking.manual.carrier', { v: value, carrier: tracking.carrier })}</span>}
      <span>
        {t.rich('tracking.manual.number', {
          v: chunks =>
            link ? (
              <a href={link} target="_blank" rel="noopener noreferrer" className="font-mono text-accent-500 underline-offset-2 hover:underline">
                {chunks}
              </a>
            ) : (
              <span className="font-mono text-foreground">{chunks}</span>
            ),
          number: tracking.awb,
        })}
      </span>
    </span>
  ) : (
    awb
  )

  if (variant === 'admin') {
    return (
      <div className="space-y-5">
        {showHistory && <ScanHistoryModal scans={tracking.scans} onClose={() => setShowHistory(false)} />}

        {statusSynced && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-xs text-green-800 dark:text-green-300">
            <svg
              className="w-3.5 h-3.5 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            {/* i18n-keys: checkout.tracking.orderStatus.* */}
            {t.rich('tracking.admin.statusSynced', {
              b: chunks => <span className="font-semibold capitalize">{chunks}</span>,
              status: t.has(`tracking.orderStatus.${statusSynced}`)
                ? t(`tracking.orderStatus.${statusSynced}`)
                : statusSynced,
            })}
          </div>
        )}
        {isException && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
              />
            </svg>
            {t.rich('tracking.admin.exception', { b: bold, status: statusLabel })}
          </div>
        )}

        <HorizontalTimeline tracking={tracking} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm border-t border-border-default pt-4">
          <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusBadge(displayType)}`}>
            {statusLabel}
          </span>
          <span className="text-foreground-secondary">{shipmentRef}</span>
          {tracking.origin && (
            <span className="text-foreground-secondary">
              {t.rich('tracking.admin.origin', { v: value, value: tracking.origin })}
            </span>
          )}
          {tracking.destination && (
            <span className="text-foreground-secondary">
              {t.rich('tracking.admin.destination', { v: value, value: tracking.destination })}
            </span>
          )}
          {tracking.pickUpDate && (
            <span className="text-foreground-secondary">
              {t.rich('tracking.admin.pickedUp', { v: value, date: fmt.date(tracking.pickUpDate, DATE_ONLY) })}
            </span>
          )}
          {tracking.expectedDelivery && (
            <span className="text-foreground-secondary">
              {t.rich('tracking.admin.edd', { v: value, date: fmt.date(tracking.expectedDelivery, DATE_ONLY) })}
            </span>
          )}
          {!tracking.manual && (
          <button
            onClick={() => loadTracking(true)}
            disabled={refreshing}
            className="ms-auto flex items-center gap-1.5 text-xs text-foreground-secondary hover:text-foreground disabled:opacity-50 transition-colors"
          >
            <svg
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            {refreshing ? t('tracking.admin.refreshing') : t('tracking.admin.refresh')}
          </button>
          )}
        </div>

        {tracking.scans?.length > 0 && (
          <div className="flex items-center justify-between pt-1">
            <p className="text-xs text-foreground-secondary">
              {t('tracking.lastUpdate', { date: latestScan?.date ? fmt.date(latestScan.date, DATE_TIME) : '—' })}
              {latestScan?.location ? ` · ${latestScan.location}` : ''}
            </p>
            <button
              onClick={() => setShowHistory(true)}
              className="text-sm text-accent-500 hover:text-accent-600 flex items-center gap-1 shrink-0 max-md:relative max-md:hit-44"
            >
              {t('tracking.viewHistory', { count: tracking.scans.length })}
              <svg className="w-3.5 h-3.5 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        )}

        {/* Delivery cost breakdown — actual invoice, weight estimate, or quote only */}
        {/*
          Delivery cost is admin-only and stays inside this branch: it shows what Delhivery
          bills US, the shortfall against what the customer paid, and the freight/COD breakdown.
          The customer render below must never gain these fields — a shortfall is commercially
          sensitive, and the customer track API deliberately omits them too.
        */}
        {(tracking.shippingAmount != null || tracking.chargedWeightKg != null || tracking.billedAmount != null) &&
          (() => {
            const inr = (n: number) => fmt.money(Number(n))
            const hasBilled = tracking.billedAmount != null
            const quoted = tracking.shippingAmount != null ? Number(tracking.shippingAmount) : null

            // The "final" figure differs by state: actual billed, or quoted+estimate, or just quoted.
            const estExtra =
              !hasBilled && tracking.extraCharge != null && tracking.extraCharge > 0 ? Number(tracking.extraCharge) : 0
            const finalAmount = hasBilled ? Number(tracking.chargedAmount ?? tracking.billedAmount) : quoted != null ? quoted + estExtra : null
            const diff = quoted != null && finalAmount != null ? Math.round((finalAmount - quoted) * 100) / 100 : null
            const overWeight =
              tracking.quotedWeightKg != null &&
              tracking.chargedWeightKg != null &&
              tracking.chargedWeightKg > tracking.quotedWeightKg

            // Delta chip styling: shortfall (we lost money) = orange, surplus = green, match = neutral.
            const canReprice = variant === 'admin' && !!tracking.awb
            const deltaTone =
              diff == null || diff === 0
                ? 'bg-surface-secondary text-foreground-secondary'
                : diff > 0
                  ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300'
                  : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
            const billedOn = tracking.billedAt ? fmt.date(tracking.billedAt, DATE_ONLY) : null
            const billedNote =
              tracking.chargedAmount != null
                ? billedOn
                  ? t('tracking.admin.chargedNoteBilled', { date: billedOn })
                  : t('tracking.admin.chargedNote')
                : billedOn
                  ? t('tracking.admin.actualNoteBilled', { date: billedOn })
                  : t('tracking.admin.actualNote')

            return (
              <div className="border-t border-border-default pt-4 mt-1">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                    {t('tracking.admin.cost')}
                  </p>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${hasBilled ? 'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300' : 'bg-surface-secondary text-foreground-muted'}`}
                  >
                    {hasBilled
                      ? t('tracking.admin.actualInvoice')
                      : estExtra > 0
                        ? t('tracking.admin.estimate')
                        : t('tracking.admin.quoted')}
                  </span>
                </div>

                {/* Hero: Quoted → Final with delta chip */}
                <div className="flex items-stretch gap-2 mb-3">
                  <div className="flex-1 rounded-lg border border-border-default bg-surface px-3 py-2">
                    <p className="text-[10px] text-foreground-muted uppercase tracking-wide">{t('tracking.admin.quoted')}</p>
                    <p className="text-base font-bold text-foreground tabular-nums">
                      {quoted != null ? inr(quoted) : '—'}
                    </p>
                    {tracking.quotedWeightKg != null && (
                      <p className="text-[10px] text-foreground-muted">{tracking.quotedWeightKg} kg</p>
                    )}
                  </div>
                  <div className="flex items-center text-foreground-muted">
                    <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  </div>
                  <div
                    className={`flex-1 rounded-lg border px-3 py-2 ${diff && diff > 0 ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-900/20' : hasBilled ? 'border-accent-300 dark:border-accent-700 bg-accent-50 dark:bg-accent-900/20' : 'border-border-default bg-surface'}`}
                  >
                    <p className="text-[10px] text-foreground-muted uppercase tracking-wide">
                      {hasBilled
                        ? tracking.chargedAmount != null
                          ? t('tracking.admin.charged')
                          : t('tracking.admin.billed')
                        : estExtra > 0
                          ? t('tracking.admin.estTotal')
                          : t('tracking.admin.charged')}
                    </p>
                    <p className="text-base font-bold text-foreground tabular-nums">
                      {finalAmount != null ? inr(finalAmount) : '—'}
                    </p>
                    {tracking.chargedWeightKg != null && (
                      <p
                        className={`text-[10px] ${overWeight ? 'text-orange-600 dark:text-orange-400 font-medium' : 'text-foreground-muted'}`}
                      >
                        {tracking.chargedWeightKg} kg{overWeight ? ' ↑' : ''}
                      </p>
                    )}
                  </div>
                </div>

                {/* Delta chip */}
                {diff != null && diff !== 0 && (
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold mb-3 ${deltaTone}`}
                  >
                    {diff > 0 ? (
                      <>
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2.5}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                        </svg>
                        {hasBilled
                          ? t('tracking.admin.overQuote', { amount: inr(Math.abs(diff)) })
                          : t('tracking.admin.overQuoteEst', { amount: inr(Math.abs(diff)) })}
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2.5}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" />
                        </svg>
                        {t('tracking.admin.underQuote', { amount: inr(Math.abs(diff)) })}
                      </>
                    )}
                  </div>
                )}

                {canReprice && (
                  <RepriceCharge
                    orderId={orderId}
                    apiBase={apiBase}
                    currentKg={tracking.chargedWeightKg ?? null}
                    currentAmount={tracking.billedAmount ?? null}
                    onDone={() => loadTracking(true)}
                  />
                )}

                {/* Itemized breakdown — only meaningful for the actual invoice */}
                {hasBilled && (
                  <dl className="rounded-lg bg-surface-secondary/50 divide-y divide-border-default text-xs">
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-foreground-muted">{t('tracking.admin.freight')}</dt>
                      <dd className="text-foreground font-medium tabular-nums">{inr(tracking.freightCharge ?? 0)}</dd>
                    </div>
                    {tracking.codCharge != null && tracking.codCharge > 0 && (
                      <div className="flex justify-between px-3 py-1.5">
                        <dt className="text-foreground-muted">{t('tracking.admin.codHandling')}</dt>
                        <dd className="text-foreground font-medium tabular-nums">{inr(tracking.codCharge)}</dd>
                      </div>
                    )}
                    {tracking.odaCharge != null && tracking.odaCharge > 0 && (
                      <div className="flex justify-between px-3 py-1.5">
                        <dt className="text-foreground-muted">{t('tracking.admin.odaSurcharge')}</dt>
                        <dd className="text-foreground font-medium tabular-nums">{inr(tracking.odaCharge)}</dd>
                      </div>
                    )}
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-foreground font-semibold">{t('tracking.admin.invoice')}</dt>
                      <dd className="text-foreground font-bold tabular-nums">{inr(tracking.billedAmount!)}</dd>
                    </div>
                    {tracking.chargedAmount != null && (
                      <div className="flex justify-between px-3 py-1.5">
                        <dt className="text-foreground font-semibold">{t('tracking.admin.walletCharge')}</dt>
                        <dd className="text-foreground font-bold tabular-nums">{inr(tracking.chargedAmount)}</dd>
                      </div>
                    )}
                  </dl>
                )}

                <p className="text-[10px] text-foreground-muted mt-2 leading-relaxed">
                  {hasBilled
                    ? billedNote
                    : estExtra > 0
                      ? t('tracking.admin.estimateNote')
                      : t('tracking.admin.quoteNote')}
                </p>
              </div>
            )
          })()}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {showHistory && <ScanHistoryModal scans={tracking.scans} onClose={() => setShowHistory(false)} />}

      <HorizontalTimeline tracking={tracking} />

      <div className="flex flex-wrap items-start gap-3">
        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${statusBadge(displayType)}`}>
          {statusLabel}
        </span>
        <div className="text-sm text-foreground-secondary">{shipmentRef}</div>
      </div>

      {tracking.manual
        ? tracking.instructions && <p dir="auto" className="whitespace-pre-line text-sm text-foreground leading-relaxed [overflow-wrap:anywhere]">{tracking.instructions}</p>
        : tracking.status && <p className="text-sm text-foreground leading-relaxed">{tracking.status.replace(/<br\s*\/?>/gi, ' ')}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        {tracking.origin && (
          <div>
            <p className="text-foreground-secondary text-xs">{t('tracking.origin')}</p>
            <p className="text-foreground font-medium">{tracking.origin}</p>
          </div>
        )}
        {tracking.destination && (
          <div>
            <p className="text-foreground-secondary text-xs">{t('tracking.destination')}</p>
            <p className="text-foreground font-medium">{tracking.destination}</p>
          </div>
        )}
        {tracking.pickUpDate && (
          <div>
            <p className="text-foreground-secondary text-xs">{t('tracking.pickedUp')}</p>
            <p className="text-foreground font-medium">{fmt.date(tracking.pickUpDate, DATE_ONLY)}</p>
          </div>
        )}
        {tracking.expectedDelivery && (
          <div>
            <p className="text-foreground-secondary text-xs">{t('tracking.expectedDelivery')}</p>
            <p className="text-foreground font-medium">{fmt.date(tracking.expectedDelivery, DATE_ONLY)}</p>
          </div>
        )}
        {promise && tracking.shipmentStatus !== 'delivered' && (
          <div className="col-span-full">
            <DeliveryPromise speed={promise.speed} promiseAt={promise.at} />
          </div>
        )}
      </div>

      {tracking.scans?.length > 0 &&
        (() => {
          const latest = tracking.scans[0]
          return (
            <div className="flex items-center justify-between border-t border-border-default pt-3">
              <p className="text-xs text-foreground-secondary">
                {t('tracking.lastUpdate', { date: latest?.date ? fmt.date(latest.date, DATE_TIME) : '—' })}
                {latest?.location ? ` · ${latest.location}` : ''}
              </p>
              <button
                onClick={() => setShowHistory(true)}
                className="text-sm text-accent-500 hover:text-accent-600 flex items-center gap-1 shrink-0 max-md:relative max-md:hit-44"
              >
                {t('tracking.viewHistory', { count: tracking.scans.length })}
                <svg className="w-3.5 h-3.5 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          )
        })()}
    </div>
  )
}

/**
 * Record Delhivery's revised charged weight.
 *
 * Delhivery reprices when the measured weight differs from what was declared, but does not
 * expose the revised weight to this account — Shipment.ChargedWeight is null on every AWB and
 * the discrepancy endpoints 404. The operator copies "Updated charged weight" off the Delhivery
 * shipment page; the cost is then computed from Delhivery's own rate API, not typed in, so the
 * figure matches their dashboard exactly.
 */
function RepriceCharge({
  orderId,
  apiBase,
  currentKg,
  currentAmount,
  onDone,
}: {
  orderId: string
  apiBase: string
  currentKg: number | null
  currentAmount: number | null
  onDone: () => void
}) {
  const t = useTranslations('checkout')
  const prices = useShopperPrices()
  const tCommon = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [kg, setKg] = useState(currentKg != null ? String(currentKg) : '')
  const [amount, setAmount] = useState(currentAmount != null ? String(currentAmount) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    const kgVal = kg.trim() === '' ? null : Number(kg)
    const amtVal = amount.trim() === '' ? null : Number(amount)
    if (kgVal == null && amtVal == null) {
      setError(t('tracking.admin.needValue'))
      return
    }
    if (kgVal != null && (!Number.isFinite(kgVal) || kgVal <= 0)) {
      setError(t('tracking.admin.badWeight'))
      return
    }
    if (amtVal != null && (!Number.isFinite(amtVal) || amtVal < 0)) {
      setError(t('tracking.admin.badAmount'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${apiBase}/${orderId}/delivery-charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chargedWeightKg: kgVal, chargedAmount: amtVal }),
      })
      const text = await res.text()
      let data: any = null
      try {
        data = JSON.parse(text)
      } catch {
        /* not JSON — surfaced below */
      }

      if (!res.ok || !data) {
        // A bare "could not save" hides whether this was a 404 (route not deployed), a 500, or
        // a real rejection. Show the status and whatever the server actually said.
        setError(
          data?.error ??
            `HTTP ${res.status} — ${
              text
                .slice(0, 120)
                .split('<')
                .map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part))
                .join('')
                .replace(/>/g, '')
                .trim() || t('tracking.admin.noBody')
            }`
        )
        return
      }
      setOpen(false)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('tracking.admin.networkError'))
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block mb-3 text-xs font-medium text-accent-600 dark:text-accent-400 hover:underline text-start"
      >
        {currentKg != null || currentAmount != null ? t('tracking.admin.updateCharge') : t('tracking.admin.enterCharge')}
      </button>
    )
  }

  return (
    <div className="mb-3 rounded-lg border border-border-default bg-surface-secondary p-3">
      <p className="text-[11px] text-foreground-secondary mb-2">
        {t('tracking.admin.repriceHelp')}
      </p>
      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('tracking.admin.weightLabel')}</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={kg}
            onChange={e => {
              setKg(e.target.value)
              setError(null)
            }}
            placeholder="2.78"
            className="w-28 px-2 py-1.5 max-md:h-control text-sm rounded border border-border-default bg-surface text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-foreground-muted">{t('tracking.admin.amountLabel', { currency: prices.sign })}</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={amount}
            onChange={e => {
              setAmount(e.target.value)
              setError(null)
            }}
            placeholder="162.70"
            className="w-32 px-2 py-1.5 max-md:h-control text-sm rounded border border-border-default bg-surface text-foreground"
          />
        </label>
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="px-3 py-1.5 max-md:min-h-control text-sm rounded-lg bg-accent-500 hover:bg-accent-600 disabled:opacity-50 text-white font-medium"
        >
          {busy ? t('tracking.admin.pricing') : tCommon('actions.save')}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            setError(null)
          }}
          className="px-3 py-1.5 max-md:min-h-control text-sm rounded-lg border border-border-default text-foreground hover:bg-surface"
        >
          {tCommon('actions.cancel')}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
