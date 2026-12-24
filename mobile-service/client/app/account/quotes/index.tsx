import { memo, useMemo, useState } from 'react'
import { FlatList, Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ban, Clock, ClipboardList, ExternalLink, FilePlus, FileText } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { listRfqs, type Rfq, type RfqStatus } from '../../../src/api/business'
import { useInfiniteList } from '../../../src/components/account/hooks'
import { InfiniteFooter } from '../../../src/components/account/ui'
import { invoiceUrl } from '../../../src/components/orders/shared'
import { paymentLabel, paymentTone, quotationUrl, rfqStatusShort, RFQ_STATUSES, rfqTone, useRequireBusiness } from '../../../src/components/business/rfq'
import { useStoreConfig } from '../../../src/hooks/useStoreConfig'
import { dateFormat, money } from '../../../src/lib/format'
import { useStoreIsIndia } from '../../../src/stores/regionStore'
import { Badge, BodySmall, Button, Caption, Card, Chip, ChipGroup, EmptyState, IconButton, Screen, ScreenHeader, Skeleton, Text, useBottomInset } from '../../../src/ui'

// Mirror of controller-service app/(business)/business/quotes/page.tsx.
// i18n-keys: mobile.quotes.list.statusMessage.*

const submitted = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
const Gap = () => <View style={{ height: 12 }} />

// Status chips, then RFQ cards: number + badges, amount, meta, actions.
function QuotesLoading() {
  return (
    <View className="pt-4">
      <View className="mb-4 flex-row gap-2 overflow-hidden px-4">
        {[52, 84, 92, 110, 96].map((w, i) => (
          <Skeleton key={i} width={w} height={38} rounded="rounded-full" />
        ))}
      </View>
      <View className="gap-3 px-4">
        {[0, 1, 2, 3].map(i => (
          <View key={i} className="rounded-panel bg-surface-elevated p-4 dark:border dark:border-border-default">
            <View className="flex-row items-start justify-between">
              <View className="gap-2">
                <Skeleton height={14} width={150} />
                <Skeleton height={20} width={72} rounded="rounded-full" />
              </View>
              <Skeleton height={28} width={80} />
            </View>
            <Skeleton height={12} width={140} className="mt-3" />
            <Skeleton height={10} width={180} rounded="rounded" className="mt-2" />
            <Skeleton height={36} width={130} rounded="rounded-xl" className="mt-3" />
          </View>
        ))}
      </View>
    </View>
  )
}

const RfqCard = memo(function RfqCard({ rfq, slug }: { rfq: Rfq; slug: string | null }) {
  const router = useRouter()
  const isIndia = useStoreIsIndia()
  const tr = useTranslations('mobile.quotes')
  const displayTotal = rfq.quotation_total ? Number(rfq.quotation_total) : rfq.requested_total ? Number(rfq.requested_total) : null
  const amount =
    rfq.order_id && rfq.invoice_total
      ? { label: tr('list.invoiceTotal'), value: Number(rfq.invoice_total) }
      : displayTotal != null && displayTotal > 0
        ? { label: rfq.quotation_total ? tr('list.quotedValue') : tr('list.requestedValue'), value: displayTotal }
        : null
  const showQuotation = rfq.status === 'converted' && !!rfq.quotation_view_token
  const showInvoice = !!rfq.order_id && !!rfq.invoice_view_token && rfq.order_status !== 'draft'
  const progress = !rfq.order_id
    ? rfq.status === 'pending'
      ? { label: tr('list.pendingReview'), tone: 'warning' as const, icon: Clock }
      : rfq.status === 'reviewed'
        ? { label: tr('list.inProgress'), tone: 'info' as const, icon: ClipboardList }
        : rfq.status === 'rejected'
          ? { label: tr('list.notAccepted'), tone: 'danger' as const, icon: Ban }
          : null
    : null

  return (
    <Card className="gap-1" wrapperClassName="mx-4" accessibilityLabel={tr('list.quoteA11y', { number: rfq.rfq_number })} onPress={() => router.push(`/account/quotes/${rfq.id}`)}>
      <View className="mb-1 flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1.5">
          <Text className="font-mono text-sm font-semibold text-foreground">{rfq.rfq_number}</Text>
          <View className="flex-row flex-wrap gap-1.5">
            <Badge label={rfqStatusShort(rfq.status)} tone={rfqTone(rfq.status)} size="sm" />
            {!!rfq.order_id && !!rfq.payment_status && <Badge label={paymentLabel(rfq.payment_status)} tone={paymentTone(rfq.payment_status)} size="sm" />}
          </View>
        </View>
        {amount && (
          <View className="items-end">
            <Caption>{amount.label}</Caption>
            <Text className="text-base font-bold text-foreground">{money(amount.value, isIndia ? 'whole' : 'fixed')}</Text>
          </View>
        )}
      </View>
      <BodySmall>
        {tr('list.itemsDate', { count: Number(rfq.item_count), date: submitted(new Date(rfq.created_at)) })}
      </BodySmall>
      {!!rfq.notes && <Caption numberOfLines={1}>{rfq.notes}</Caption>}
      <Caption className="italic">{tr.has(`list.statusMessage.${rfq.status}`) ? tr(`list.statusMessage.${rfq.status}`) : ''}</Caption>
      {(showQuotation || showInvoice || progress) && (
        <View className="mt-2 flex-row flex-wrap gap-2">
          {showQuotation && (
            <Button
              label={rfq.quote_number ? tr('viewQuotationNumber', { number: rfq.quote_number }) : tr('viewQuotation')}
              icon={ExternalLink}
              variant="outline"
              size="sm"
              block={false}
              onPress={() => Linking.openURL(quotationUrl(slug, rfq.quotation_view_token!))}
            />
          )}
          {showInvoice && (
            <Button
              label={rfq.invoice_number ? tr('viewInvoiceNumber', { number: rfq.invoice_number }) : tr('viewInvoice')}
              icon={ExternalLink}
              size="sm"
              block={false}
              onPress={() => Linking.openURL(invoiceUrl(slug, rfq.invoice_view_token!))}
            />
          )}
          {progress && <Badge label={progress.label} tone={progress.tone} icon={progress.icon} />}
        </View>
      )}
    </Card>
  )
})

export default function QuotesScreen() {
  const bottom = useBottomInset()
  const router = useRouter()
  const tr = useTranslations('mobile.quotes')
  const { ready, user } = useRequireBusiness()
  const slug = useStoreConfig().slug
  const [filterStatus, setFilterStatus] = useState<'all' | RfqStatus>('all')
  const [refreshing, setRefreshing] = useState(false)

  const list = useInfiniteList<Rfq>({
    key: ['rfqs', user?.id ?? null],
    enabled: ready,
    pageSize: 20,
    fetchPage: async p => {
      const d = await listRfqs(p)
      return { rows: d.rfqs || [], total: d.total ?? null }
    },
  })
  const rfqs = list.rows
  const filtered = useMemo(() => (filterStatus === 'all' ? rfqs : rfqs.filter(r => r.status === filterStatus)), [rfqs, filterStatus])

  const header = (
    <ScreenHeader
      title={tr('list.title')}
      actions={<IconButton icon={FilePlus} label={tr('newRequest')} onPress={() => router.push('/account/quotes/new')} />}
    />
  )

  return (
    <Screen header={header} mode="none" loading={!ready || list.loading} skeleton={<QuotesLoading />}>
      <FlatList
        data={filtered}
        keyExtractor={r => r.id}
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.5}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true)
          await list.reload().catch(() => {})
          setRefreshing(false)
        }}
        contentContainerStyle={{ paddingBottom: bottom }}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={
          rfqs.length > 0 ? (
            <ChipGroup scroll className="mb-4 pt-4">
              {(['all', ...RFQ_STATUSES] as const).map(s => (
                <Chip key={s} label={s === 'all' ? tr('list.all') : rfqStatusShort(s)} selected={filterStatus === s} onPress={() => setFilterStatus(s)} />
              ))}
            </ChipGroup>
          ) : undefined
        }
        ListEmptyComponent={
          rfqs.length === 0 ? (
            <EmptyState icon={FileText} title={tr('list.emptyTitle')} message={tr('list.emptyMessage')}>
              <View className="mt-5 w-full max-w-[260px] gap-2">
                <Button label={tr('newRequest')} size="md" onPress={() => router.push('/account/quotes/new')} />
                <Button label={tr('list.browse')} variant="ghost" size="md" onPress={() => router.navigate('/(tabs)/products')} />
              </View>
            </EmptyState>
          ) : (
            <BodySmall className="py-8 text-center">{list.hasMore ? tr('list.noneWithStatusMore') : tr('list.noneWithStatus')}</BodySmall>
          )
        }
        renderItem={({ item }) => <RfqCard rfq={item} slug={slug} />}
        ListFooterComponent={
          <View className="px-4">
            <InfiniteFooter shown={rfqs.length} list={list} noun={tr('list.noun')} />
          </View>
        }
      />
    </Screen>
  )
}
