import { memo, useMemo, useState } from 'react'
import { FlatList, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CreditCard, Receipt } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { listTransactions, type Transaction } from '../../src/api/account'
import { useInfiniteList, useRequireAuth } from '../../src/components/account/hooks'
import { InfiniteFooter } from '../../src/components/account/ui'
import { getTranslations } from '../../src/i18n'
import { Badge, Caption, Card, Chip, ChipGroup, EmptyState, ModalSheet, Radio, Screen, Skeleton, statusTone, Text, TextButton, useBottomInset } from '../../src/ui'
import { dateFormat, numberFormat } from '../../src/lib/format'

// Mirror of controller-service components/shared/AccountTransactions.tsx (visitor).

const STATUSES = ['all', 'completed', 'pending', 'failed', 'refunded'] as const
function statusLabel(s: string) {
  const tr = getTranslations('mobile.transactions.status')
  // i18n-keys: mobile.transactions.status.*
  return tr.has(s) ? tr(s) : s
}
const txnTone = (s: string) => (['completed', 'pending', 'failed', 'refunded'].includes(s) ? statusTone(s) : 'neutral')
// One formatter each rather than a toLocale* per row (each builds a new Intl formatter).
const rupees = numberFormat({ style: 'currency', currency: 'INR' })
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
const time = dateFormat({ hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const Gap = () => <View style={{ height: 12 }} />

// The filter holds the key; the words are picked when drawn. Razorpay's QR and link gateways read as Razorpay.
const methodKey = (method: string, gateway: string) => ((gateway || '').startsWith('razorpay') ? 'razorpay' : method || 'na')

// Brand names stay as written. i18n-keys: mobile.transactions.method.*
const BRAND: Record<string, string> = { razorpay: 'Razorpay', upi: 'UPI', upi_manual: 'UPI', phonepe: 'PhonePe' }
const METHOD: Record<string, string> = {
  cod: 'cod',
  bank_transfer: 'bankTransfer',
  na: 'na',
  unknown: 'na',
  cash: 'cash',
  cheque: 'cheque',
  card: 'card',
  netbanking: 'netbanking',
  wallet: 'wallet',
  manual: 'manual',
  other: 'other',
  razorpay_dispute: 'razorpayDispute',
  razorpay_dashboard: 'razorpayDashboard',
}
function methodLabel(key: string) {
  if (BRAND[key]) return BRAND[key]
  if (METHOD[key]) return getTranslations('mobile.transactions.method')(METHOD[key])
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ')
}

// Status chips, then transaction cards: badges, amount + order, date.
function TransactionsLoading() {
  return (
    <View className="pt-4">
      <View className="mb-4 flex-row gap-2 overflow-hidden px-4">
        {[52, 104, 84, 70, 92].map((w, i) => (
          <Skeleton key={i} width={w} height={38} rounded="rounded-full" />
        ))}
      </View>
      <View className="gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <View key={i} className="mx-4 rounded-panel bg-surface-elevated p-4 dark:border dark:border-border-default">
            <View className="mb-3 flex-row gap-2">
              <Skeleton height={24} width={84} rounded="rounded-full" />
              <Skeleton height={24} width={76} rounded="rounded-full" />
            </View>
            <View className="flex-row items-center gap-4">
              <Skeleton height={22} width={100} />
              <Skeleton height={13} width={110} />
            </View>
            <Skeleton height={10} width="60%" rounded="rounded" className="mt-2" />
            <Skeleton height={12} width={130} className="mt-4" />
          </View>
        ))}
      </View>
    </View>
  )
}

const TxnCard = memo(function TxnCard({ txn }: { txn: Transaction }) {
  const router = useRouter()
  const tr = useTranslations('mobile.transactions')
  const at = new Date(txn.createdAt)
  return (
    <Card className="mx-4">
      <View className="mb-2 flex-row flex-wrap items-center gap-2">
        <Badge label={statusLabel(txn.status)} tone={txnTone(txn.status)} />
        <Badge label={methodLabel(methodKey(txn.paymentMethod, txn.paymentGateway))} />
      </View>
      <View className="flex-row flex-wrap items-center" style={{ columnGap: 16, rowGap: 4 }}>
        <Text className="font-display text-xl font-extrabold text-foreground">{rupees(Number(txn.amount))}</Text>
        <TextButton label={tr('order', { number: `#${txn.orderNumber}` })} onPress={() => router.push(`/orders/${txn.orderId}`)} />
      </View>
      {!!txn.transactionId && (
        <Caption className="mt-1 font-mono" numberOfLines={1}>
          TXN: {txn.transactionId}
        </Caption>
      )}
      <Text className="mt-3 text-[13px] text-foreground-muted">
        {day(at)} · {time(at)}
      </Text>
    </Card>
  )
})

export default function TransactionsScreen() {
  const bottom = useBottomInset()
  const router = useRouter()
  const tr = useTranslations('mobile.transactions')
  const user = useRequireAuth()
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [filterMethod, setFilterMethod] = useState<string>('all')
  const [methodOpen, setMethodOpen] = useState(false)

  const list = useInfiniteList<Transaction>({
    key: ['transactions', user?.id ?? null],
    enabled: !!user,
    pageSize: 10,
    fetchPage: async p => {
      const d = await listTransactions(p)
      return { rows: d.transactions || [], total: Number(d.total ?? 0) }
    },
  })
  const transactions = list.rows

  const methods = useMemo(() => Array.from(new Set(transactions.map(x => methodKey(x.paymentMethod, x.paymentGateway)))), [transactions])
  const filtered = useMemo(
    () =>
      transactions.filter(x => {
        if (filterStatus !== 'all' && x.status !== filterStatus) return false
        if (filterMethod !== 'all' && methodKey(x.paymentMethod, x.paymentGateway) !== filterMethod) return false
        return true
      }),
    [transactions, filterStatus, filterMethod]
  )

  const header =
    transactions.length > 0 ? (
      <ChipGroup scroll className="mb-4 pt-4">
        {STATUSES.map(s => (
          <Chip key={s} label={s === 'all' ? tr('all') : statusLabel(s)} selected={filterStatus === s} onPress={() => setFilterStatus(s)} />
        ))}
        {methods.length > 1 && (
          <Chip
            label={filterMethod === 'all' ? tr('allMethods') : methodLabel(filterMethod)}
            icon={CreditCard}
            selected={filterMethod !== 'all'}
            onPress={() => setMethodOpen(true)}
          />
        )}
      </ChipGroup>
    ) : undefined

  return (
    <Screen title={tr('title')} mode="none">
      {!user || list.loading ? (
        <FlatList data={[]} renderItem={() => null} ListHeaderComponent={<TransactionsLoading />} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={x => x.id}
          ListHeaderComponent={header}
          contentContainerStyle={{ paddingBottom: bottom }}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.5}
          ItemSeparatorComponent={Gap}
          ListEmptyComponent={
            transactions.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title={tr('emptyTitle')}
                message={tr('emptyMessage')}
                actionLabel={tr('browse')}
                onAction={() => router.navigate('/(tabs)/products')}
              />
            ) : undefined
          }
          ListFooterComponent={
            <View className="px-4">
              <InfiniteFooter shown={transactions.length} list={list} noun={tr('noun')} />
            </View>
          }
          renderItem={({ item }) => <TxnCard txn={item} />}
        />
      )}

      <ModalSheet open={methodOpen} onClose={() => setMethodOpen(false)} title={tr('paymentMethod')}>
        <View className="pb-2">
          {['all', ...methods].map(m => (
            <Radio
              key={m}
              selected={filterMethod === m}
              label={m === 'all' ? tr('allMethods') : methodLabel(m)}
              onSelect={() => {
                setFilterMethod(m)
                setMethodOpen(false)
              }}
            />
          ))}
        </View>
      </ModalSheet>
    </Screen>
  )
}
