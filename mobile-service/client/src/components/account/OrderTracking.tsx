import { useState } from 'react'
import { Linking, ScrollView, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { getTracking, type TrackingData, type TrackingScan } from '../../api/account'
import { getTranslations } from '../../i18n'
import { ltr } from '../../i18n/bidi'
import { fmtDate } from '../../lib/format'
import { status } from '../../theme'
import { Badge, Caption, Divider, ModalSheet, Skeleton, Text, TextButton, type Tone } from '../../ui'

// Mirror of controller-service components/DelhiveryTracking.tsx (customer variant).

const EXCEPTION_TYPES = new Set(['UD', 'NDR', 'HOLD', 'LOST', 'MIS'])

function resolveDisplayType(statusType: string | null, scans: TrackingScan[]): string | null {
  const type = statusType?.toUpperCase() ?? ''
  const staleCreated = type === 'PP' || type === 'MF'
  if (!EXCEPTION_TYPES.has(type) && !staleCreated) return statusType
  for (const scan of scans) {
    const a = (scan?.activity ?? '').toLowerCase()
    if (a.includes('delivered') && !a.includes('out for')) return 'DL'
    if (a.includes('out for delivery')) return 'OD'
    if (a.includes('rto delivered') || a.includes('return delivered') || a.includes('returned to origin')) return 'RTO-DL'
    if (a.includes('out for return')) return 'RTO-OT'
    if (a.includes('return in transit') || a.includes('in return transit')) return 'RTO-IT'
    if (a.includes('rto initiated') || a.includes('return initiated')) return 'RTO'
    if (a.includes('in transit') || a === 'transit') return 'IT'
    if (a.includes('picked up') || a.includes('shipment picked') || a.includes('pickup')) return 'PU'
    if (a === 'manifested' || a.includes('manifest')) return 'MF'
  }
  return statusType
}

const DB_TYPE: Record<string, string> = {
  created: 'PP',
  picked_up: 'PU',
  in_transit: 'IT',
  out_for_delivery: 'OD',
  delivery_attempted: 'NDR',
  delivered: 'DL',
  rto_initiated: 'RTO',
  rto_in_transit: 'RTO-IT',
  rto_out_for_return: 'RTO-OT',
  rto_delivered: 'RTO-DL',
}

function badge(type: string | null): Tone {
  switch (type?.toUpperCase()) {
    case 'DL':
      return 'success'
    case 'OT':
    case 'OD':
    case 'DISPATCHED':
      return 'info'
    case 'IT':
    case 'PU':
      return 'warning'
    case 'NDR':
      return 'progress'
    case 'RTO':
    case 'RTO-IT':
    case 'RTO-OT':
    case 'RTO-DL':
    case 'HOLD':
    case 'MIS':
    case 'LOST':
      return 'danger'
    default:
      return 'neutral'
  }
}

// Status codes to message keys. i18n-keys: mobile.tracking.status.*
const LABEL: Record<string, string> = {
  PP: 'created',
  MF: 'created',
  PU: 'pickedUp',
  IT: 'inTransit',
  OT: 'outForDelivery',
  OD: 'outForDelivery',
  DISPATCHED: 'outForDelivery',
  DL: 'delivered',
  NDR: 'attempted',
  RTO: 'returnInitiated',
  'RTO-IT': 'returningToOrigin',
  'RTO-OT': 'outForReturn',
  'RTO-DL': 'returnedToOrigin',
  HOLD: 'onHold',
  MIS: 'misrouted',
  LOST: 'lost',
}
const label = (type: string | null) => {
  const tr = getTranslations('mobile.tracking')
  const key = LABEL[type?.toUpperCase() ?? '']
  if (key) return tr(`status.${key}`)
  // A code we don't know (UD, rto_lost) reads as in progress; a courier's own words show as sent.
  return !type || /^[A-Z0-9-]+$/.test(type) || /^[a-z_]+$/.test(type) ? tr('status.inProgress') : type
}

const DATE_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }
const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric' }

const FORWARD_STEP: Record<string, number> = { delivered: 4, delivery_attempted: 3, out_for_delivery: 3, in_transit: 2, picked_up: 1 }
const REVERSE_STEP: Record<string, number> = {
  delivered: 4,
  rto_delivered: 4,
  out_for_delivery: 3,
  rto_out_for_return: 3,
  in_transit: 2,
  rto_in_transit: 2,
  rto_initiated: 1,
  picked_up: 1,
}
const STEPS = ['created', 'pickedUp', 'inTransit', 'outForDelivery', 'delivered']
const REVERSE_STEPS = ['pickupScheduled', 'pickedUp', 'inTransit', 'outForReturn', 'received']

const RANK: Record<string, number> = { PP: 1, MF: 1, PU: 2, IT: 3, OT: 4, OD: 4, NDR: 5, DL: 6, RTO: 7, 'RTO-IT': 8, 'RTO-OT': 9, 'RTO-DL': 10 }

function Timeline({ tracking }: { tracking: TrackingData }) {
  const tr = useTranslations('mobile.tracking')
  const reverse = tracking.orderType === 'Pickup' || tracking.reverseInTransit === true
  const active = (reverse ? REVERSE_STEP : FORWARD_STEP)[tracking.shipmentStatus ?? ''] ?? 0
  const steps = reverse ? REVERSE_STEPS : STEPS
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View className="flex-row items-start" style={{ minWidth: 480 }}>
        {steps.map((step, i) => {
          const done = i < active
          const current = i === active
          return (
            <View key={step} className="flex-1 items-center">
              {i > 0 && <View className={`absolute left-0 h-0.5 w-1/2 ${done || current ? 'bg-accent-500' : 'bg-border-default'}`} style={{ top: 13 }} />}
              {i < steps.length - 1 && <View className={`absolute right-0 h-0.5 w-1/2 ${done ? 'bg-accent-500' : 'bg-border-default'}`} style={{ top: 13 }} />}
              <View
                className={`z-10 w-7 h-7 rounded-full border-2 items-center justify-center ${
                  done ? 'bg-accent-500 border-accent-500' : current ? 'bg-surface-elevated border-accent-500' : 'bg-surface border-border-default'
                }`}
              >
                {done ? <Check size={14} color={status.white} strokeWidth={3} /> : <View className={`w-2.5 h-2.5 rounded-full ${current ? 'bg-accent-500' : 'bg-border-default'}`} />}
              </View>
              <Text className={`mt-2 text-xs text-center px-1 ${current ? 'text-accent-500 font-semibold' : done ? 'text-foreground font-medium' : 'text-foreground-muted'}`}>
                {tr(`status.${step}`)}
              </Text>
            </View>
          )
        })}
      </View>
    </ScrollView>
  )
}

function History({ open, scans, onClose }: { open: boolean; scans: TrackingScan[]; onClose: () => void }) {
  const tr = useTranslations('mobile.tracking')
  return (
    <ModalSheet open={open} onClose={onClose} title={tr('history')} maxHeightRatio={0.8}>
      <View className="ml-2 border-l-2 border-border-default">
        {scans.map((scan, i) => (
          <View key={i} className="pb-4 pl-4">
            <View className={`absolute h-2 w-2 rounded-full ${i === 0 ? 'bg-accent-500' : 'bg-border-default'}`} style={{ left: -5, top: 6 }} />
            <Caption>{scan.date ? fmtDate(scan.date, DATE_TIME) : '—'}</Caption>
            <Text className="text-sm font-medium text-foreground">{scan.activity || '—'}</Text>
            {!!scan.location && <Text className="text-xs text-foreground-secondary">{scan.location}</Text>}
            {!!scan.instructions && <Text className="text-xs italic text-foreground-muted">{scan.instructions}</Text>}
          </View>
        ))}
      </View>
    </ModalSheet>
  )
}

export default function OrderTracking({ orderId, trackPath = 'track' }: { orderId: string; trackPath?: string }) {
  const tr = useTranslations('mobile.tracking')
  const [showHistory, setShowHistory] = useState(false)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['order-tracking', orderId, trackPath],
    queryFn: () => getTracking(orderId, trackPath),
    retry: 0,
  })

  if (isLoading) {
    // The stepper, then the status pill and AWB.
    return (
      <View className="gap-4">
        <View className="overflow-hidden">
          <View className="flex-row items-start" style={{ minWidth: 480 }}>
            {STEPS.map(step => (
              <View key={step} className="flex-1 items-center gap-2">
                <Skeleton width={28} height={28} rounded="rounded-full" />
                <Skeleton width="70%" height={10} rounded="rounded" />
              </View>
            ))}
          </View>
        </View>
        <View className="flex-row items-center gap-3">
          <Skeleton width={96} height={24} rounded="rounded-full" />
          <Skeleton width={140} height={13} />
        </View>
      </View>
    )
  }
  const tracking = data?.tracking
  if (isError || data?.error || !tracking) {
    return <Text className="text-sm text-foreground-muted py-1">{data?.error || (isError ? tr('loadFailed') : tr('notYet'))}</Text>
  }

  const fromApi = tracking.statusType ? resolveDisplayType(tracking.statusType, tracking.scans) : null
  const fromDb = DB_TYPE[tracking.shipmentStatus ?? ''] ?? null
  const apiRank = RANK[fromApi?.toUpperCase() ?? ''] ?? 0
  const dbRank = RANK[fromDb?.toUpperCase() ?? ''] ?? 0
  const displayType = dbRank > apiRank ? fromDb : (fromApi ?? fromDb)
  const latest = tracking.scans?.[0]
  const link = tracking.manual && /^https?:\/\//i.test(tracking.trackingUrl ?? '') ? tracking.trackingUrl! : null

  const facts = [
    tracking.origin && { k: tr('facts.origin'), v: tracking.origin },
    tracking.destination && { k: tr('facts.destination'), v: tracking.destination },
    tracking.pickUpDate && { k: tr('status.pickedUp'), v: fmtDate(tracking.pickUpDate, DATE) },
    tracking.expectedDelivery && { k: tr('facts.expected'), v: fmtDate(tracking.expectedDelivery, DATE) },
  ].filter(Boolean) as { k: string; v: string }[]

  return (
    <View className="gap-4">
      <History open={showHistory} scans={tracking.scans} onClose={() => setShowHistory(false)} />
      <Timeline tracking={tracking} />
      <View className="flex-row flex-wrap items-start gap-3">
        <Badge label={label(displayType)} tone={badge(displayType)} />
        {tracking.manual ? (
          <View className="shrink gap-0.5">
            {tracking.carrier ? (
              <Text className="text-sm text-foreground-secondary">
                {tr.rich('manual.carrier', { carrier: tracking.carrier, v: chunks => <Text className="text-sm text-foreground">{chunks}</Text> })}
              </Text>
            ) : null}
            <Text className="text-sm text-foreground-secondary">
              {tr.rich('manual.number', {
                number: ltr(tracking.awb),
                v: chunks =>
                  link ? (
                    <Text accessibilityRole="link" onPress={() => Linking.openURL(link)} className="font-mono text-sm text-accent-600 underline dark:text-accent-400">
                      {chunks}
                    </Text>
                  ) : (
                    <Text className="font-mono text-sm text-foreground">{chunks}</Text>
                  ),
              })}
            </Text>
          </View>
        ) : (
          <Text className="text-sm text-foreground-secondary">
            AWB: <Text className="font-mono text-foreground">{tracking.awb}</Text>
          </Text>
        )}
      </View>
      {!!tracking.status && <Text className="text-sm text-foreground leading-relaxed">{tracking.status.replace(/<br\s*\/?>/gi, ' ')}</Text>}
      {facts.length > 0 && (
        <View className="flex-row flex-wrap" style={{ rowGap: 12 }}>
          {facts.map(f => (
            <View key={f.k} style={{ width: '50%' }}>
              <Text className="text-foreground-secondary text-xs">{f.k}</Text>
              <Text className="text-foreground font-medium text-sm">{f.v}</Text>
            </View>
          ))}
        </View>
      )}
      {tracking.scans?.length > 0 && (
        <View>
          <Divider className="mb-3" />
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-xs text-foreground-secondary">
              {tr('lastUpdate', { time: latest?.date ? fmtDate(latest.date, DATE_TIME) : '—' })}
              {latest?.location ? ` · ${latest.location}` : ''}
            </Text>
            <TextButton label={tr('viewHistory', { count: tracking.scans.length })} onPress={() => setShowHistory(true)} />
          </View>
        </View>
      )}
    </View>
  )
}
