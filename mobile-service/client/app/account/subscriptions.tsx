import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, MapPin, Repeat } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { getSubscriptions, subscriptionAction, type SubscriptionItem } from '../../src/api/account'
import { listAddresses } from '../../src/api/addresses'
import { useRequireAuth } from '../../src/components/account/hooks'
import { unitSymbol } from '../../../../infra/shared/api-contracts/src/unit-symbol'
import { fmtDate, money } from '../../src/lib/format'
import { absUrl } from '../../src/lib/links'
import { showToast } from '../../src/stores/toastStore'
import { useTokens } from '../../src/theme'
import { Badge, BodySmall, Button, Caption, Card, confirm, Divider, EmptyState, List, ListGroup, ListRow, Screen, Skeleton, Text, TextButton, type Tone } from '../../src/ui'

// Mirror of controller-service components/subscriptions/MySubscriptions.tsx (visitor).

type Action = 'cancel' | 'pause' | 'resume' | 'address'

const STATUS_TONE: Record<string, Tone> = {
  active: 'success',
  authenticated: 'info',
  created: 'info',
  pending: 'warning',
  paused: 'warning',
  halted: 'danger',
}
const ENDED = new Set(['cancelled', 'completed', 'expired'])

const dayOf = (d: string | null) => (d ? fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

// Subscription cards: image, name + status, plan lines, action buttons.
function SubscriptionsLoading() {
  return (
    <>
      {[0, 1].map(i => (
        <View key={i} className="gap-4 rounded-panel bg-surface-elevated p-4 dark:border dark:border-border-default">
          <View className="flex-row items-start gap-3">
            <Skeleton width={64} height={64} rounded="rounded-xl" />
            <View className="flex-1 gap-2">
              <View className="flex-row items-center gap-2">
                <Skeleton height={15} width="50%" />
                <Skeleton height={24} width={64} rounded="rounded-full" />
              </View>
              <Skeleton height={12} width="75%" />
              <Skeleton height={12} width="45%" />
              <Skeleton height={10} width="85%" rounded="rounded" />
            </View>
          </View>
          <View className="flex-row gap-2">
            <Skeleton height={40} width={76} rounded="rounded-xl" />
            <Skeleton height={40} width={140} rounded="rounded-xl" />
            <Skeleton height={40} width={80} rounded="rounded-xl" />
          </View>
        </View>
      ))}
    </>
  )
}

export default function SubscriptionsScreen() {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.subscriptions')
  const common = useTranslations('common')
  const qc = useQueryClient()
  const user = useRequireAuth()
  const key = ['subscriptions', user?.id ?? null]
  const { data: subs = [], isLoading } = useQuery({ queryKey: key, queryFn: getSubscriptions, enabled: !!user })
  const [busy, setBusy] = useState<string | null>(null)
  const [addressFor, setAddressFor] = useState<string | null>(null)
  const [openOrders, setOpenOrders] = useState<Record<string, boolean>>({})
  const { data: addresses = [] } = useQuery({ queryKey: ['addresses'], queryFn: listAddresses, enabled: !!addressFor })

  const run = async (id: string, action: Action, addressId?: string) => {
    setBusy(id)
    try {
      const data = await subscriptionAction(id, action, addressId)
      qc.setQueryData<SubscriptionItem[]>(key, prev => (prev ?? []).map(s => (s.id === id ? data.subscription : s)))
      setAddressFor(null)
      showToast(tr('updated'), 'success')
    } catch (e: any) {
      showToast(e?.message || tr('updateFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const ask = async (s: SubscriptionItem, action: Exclude<Action, 'address'>) => {
    const copy = {
      cancel: {
        title: tr('cancel.title'),
        message: s.isDigital ? tr('cancel.messageAccess', { date: dayOf(s.currentEnd) }) : tr('cancel.messageDeliveries', { date: dayOf(s.currentEnd) }),
        label: tr('cancel.confirm'),
        danger: true,
      },
      pause: { title: tr('pause.title'), message: tr('pause.message'), label: tr('pause.action'), danger: false },
      resume: { title: tr('resume.title'), message: tr('resume.message'), label: tr('resume.action'), danger: false },
    }[action]
    if (await confirm({ title: copy.title, message: copy.message, confirmLabel: copy.label, destructive: copy.danger })) run(s.id, action)
  }

  const changeAddress = async (id: string, addressId: string) => {
    if (await confirm({ title: tr('address.confirmTitle'), message: tr('address.confirmMessage'), confirmLabel: tr('address.change') })) run(id, 'address', addressId)
  }

  // The server's words are English; ours follow the app. i18n-keys: mobile.subscriptions.status.* mobile.subscriptions.interval.*
  const statusText = (s: SubscriptionItem) => (tr.has(`status.${s.status}`) ? tr(`status.${s.status}`) : s.statusLabel)
  const intervalText = (s: SubscriptionItem) => (tr.has(`interval.${s.interval}`) ? tr(`interval.${s.interval}`) : s.intervalLabel)

  const renderItem = ({ item: s }: { item: SubscriptionItem }) => {
    const ended = ENDED.has(s.status)
    const canCancel = !ended && !s.cancelAtCycleEnd && s.status !== 'created'
    const canPause = s.status === 'active' && !s.cancelAtCycleEnd
    const canResume = s.status === 'paused'
    const canAddress = !s.isDigital && !ended
    const paid = s.currentCycle ?? 0
    const locked = !!s.minCycles && paid < s.minCycles
    const img = absUrl(s.imageUrl)
    const busyHere = busy === s.id
    return (
      <Card className="gap-4">
        <View className="flex-row items-start gap-3">
          {img && <Image source={{ uri: img }} recyclingKey={img} accessible={false} style={{ width: 64, height: 64, borderRadius: 12 }} contentFit="cover" />}
          <View className="flex-1">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text accessibilityRole="link" onPress={() => router.push(`/product/${s.productSlug}`)} className="text-[15px] font-semibold text-foreground" numberOfLines={1}>
                {s.productName}
              </Text>
              <Badge label={statusText(s)} tone={STATUS_TONE[s.status] ?? 'neutral'} size="sm" />
              {s.cancelAtCycleEnd && !ended && <Caption>{tr('ends', { date: dayOf(s.currentEnd) })}</Caption>}
            </View>
            <BodySmall className="mt-0.5">
              {money(s.amount)} · {intervalText(s)}
              {!s.isDigital && ` · ${tr('qty', { quantity: s.unit ? `${s.quantity} ${unitSymbol(s.unit)}` : s.quantity })}`}
              {s.totalCycles ? ` · ${tr('cycleOf', { paid, total: s.totalCycles })}` : ''}
            </BodySmall>
            {!ended && !s.cancelAtCycleEnd && !!s.nextChargeAt && <BodySmall>{tr('nextCharge', { date: dayOf(s.nextChargeAt) })}</BodySmall>}
            {s.isDigital && !!s.accessExpiresAt && <BodySmall>{tr('accessUntil', { date: dayOf(s.accessExpiresAt) })}</BodySmall>}
            {s.address && (
              <Caption className="mt-1">
                {s.address.name}, {s.address.line1}, {s.address.city}, {s.address.state} {s.address.pincode}
              </Caption>
            )}
          </View>
        </View>

        {!ended && (
          <View className="gap-2">
            <View className="flex-row flex-wrap gap-2">
              {canPause && <Button label={tr('pause.action')} accessibilityLabel={tr('pause.a11y', { name: s.productName })} variant="secondary" size="sm" block={false} disabled={busyHere || locked} onPress={() => ask(s, 'pause')} />}
              {canResume && <Button label={tr('resume.action')} accessibilityLabel={tr('resume.a11y', { name: s.productName })} variant="secondary" size="sm" block={false} disabled={busyHere} onPress={() => ask(s, 'resume')} />}
              {canAddress && <Button label={tr('address.change')} accessibilityLabel={tr('address.a11y', { name: s.productName })} icon={MapPin} variant="secondary" size="sm" block={false} disabled={busyHere} onPress={() => setAddressFor(s.id)} />}
              {canCancel && <Button label={common('actions.cancel')} accessibilityLabel={tr('cancel.a11y', { name: s.productName })} variant="destructive" size="sm" block={false} disabled={busyHere || locked} onPress={() => ask(s, 'cancel')} />}
            </View>
            {locked && (canPause || canCancel) && (
              <Caption>
                {tr('locked', { min: Number(s.minCycles), paid })}
              </Caption>
            )}
          </View>
        )}

        {addressFor === s.id && (
          <View className="gap-2">
            <Text className="text-sm font-semibold text-foreground">{tr('address.heading')}</Text>
            {addresses.length === 0 ? (
              <Text className="text-sm text-foreground-muted">
                {tr.rich('address.none', {
                  link: chunks => (
                    <Text accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400" onPress={() => router.push('/account/addresses')}>
                      {chunks}
                    </Text>
                  ),
                })}
              </Text>
            ) : (
              <ListGroup>
                {addresses.map(a => (
                  <ListRow key={a.id} icon={MapPin} title={a.full_name} subtitle={`${a.city} ${a.postal_code}`} disabled={busyHere} onPress={() => changeAddress(s.id, a.id)} />
                ))}
              </ListGroup>
            )}
            <TextButton label={common('actions.close')} tone="muted" onPress={() => setAddressFor(null)} />
          </View>
        )}

        {s.orders.length > 0 && (
          <View>
            <Divider className="mb-3" />
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !!openOrders[s.id] }}
              onPress={() => setOpenOrders(o => ({ ...o, [s.id]: !o[s.id] }))}
              className="min-h-[36px] flex-row items-center gap-1.5"
            >
              <View style={{ transform: [{ rotate: openOrders[s.id] ? '0deg' : '-90deg' }] }}>
                <ChevronDown size={16} color={t.foregroundSecondary} />
              </View>
              <Text className="text-sm font-medium text-foreground-secondary">{tr('cycleOrders', { count: s.orders.length })}</Text>
            </Pressable>
            {openOrders[s.id] && (
              <View className="mt-2 gap-2">
                {s.orders.map(o => (
                  <View key={o.id} className="flex-row items-center justify-between gap-2">
                    <TextButton label={tr('cycleOrder', { cycle: o.cycle, order: o.orderNumber })} onPress={() => router.push(`/orders/${o.id}`)} />
                    <Text className="text-[13px] text-foreground-secondary">
                      {dayOf(o.createdAt)} · {money(o.total)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </Card>
    )
  }

  if (!user || isLoading || subs.length === 0) {
    return (
      <Screen title={tr('title')} contentClassName="gap-4">
        {!user || isLoading ? (
          <SubscriptionsLoading />
        ) : (
          <EmptyState icon={Repeat} title={tr('emptyTitle')} message={tr('emptyMessage')} actionLabel={tr('browse')} onAction={() => router.navigate('/(tabs)')} />
        )}
      </Screen>
    )
  }

  return (
    <Screen title={tr('title')} mode="none">
      <List data={subs} keyExtractor={s => s.id} renderItem={renderItem} extraData={[busy, addressFor, openOrders, addresses]} gap={16} />
    </Screen>
  )
}
