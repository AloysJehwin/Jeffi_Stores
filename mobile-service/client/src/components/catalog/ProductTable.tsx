import { Pressable, View } from 'react-native'
import { announcesReduction } from '../../lib/prior-price'
import PriorPriceText from '../product/PriorPriceText'
import PackNote from '../product/PackNote'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { ArrowDown, ArrowUp, ArrowUpDown, Box } from 'lucide-react-native'
import { ChevronRight } from '../../ui/dir-icons'
import { useTranslations } from 'use-intl'
import { Badge, Card, Text } from '../../ui'
import type { ListingCard } from '../../api/products'
import { absUrl } from '../../lib/links'
import { money } from '../../lib/format'
import { cardPrice } from '../../lib/pack'
import { useTokens } from '../../theme'
import { PRODUCT_TABLE_COLUMNS, nextTableSort, tableSortState, type ProductTableColumn } from './listing'

// ProductGrid's table view (TableRow + StockBadge).

function StockBadge({ effectiveStock, stockStatus }: { effectiveStock: number; stockStatus: string }) {
  const tr = useTranslations('mobile.productCard')
  const [tone, label] =
    effectiveStock === 0 || stockStatus === 'Out of Stock'
      ? (['danger', tr('outOfStock')] as const)
      : stockStatus === 'Low Stock'
        ? (['warning', tr('lowStock')] as const)
        : (['success', tr('inStock')] as const)
  return <Badge label={label} tone={tone} size="sm" />
}

function TableRow({ product: c, stripe, last }: { product: ListingCard; stripe: boolean; last: boolean }) {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.productCard')
  const src = absUrl(c.primaryImage?.thumbnail_url || c.primaryImage?.image_url)
  const specs = [c.grade, c.material, c.finish].filter(Boolean) as string[]
  const mrp = c.mrp
  const off = c.mrpDiscount

  return (
    <Pressable
      onPress={() => router.push(`/product/${c.slug}`)}
      accessibilityRole="button"
      accessibilityLabel={c.name}
      className={`flex-row items-center gap-3 px-4 py-3 active:bg-accent-50 dark:active:bg-accent-900/10 ${last ? '' : 'border-b border-border-default'} ${stripe ? 'bg-surface-secondary/30' : ''}`}
    >
      <View className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-border-default bg-surface-secondary">
        {src ? (
          <Image recyclingKey={src} source={{ uri: src }} contentFit="contain" style={{ flex: 1, margin: 4 }} accessibilityLabel={c.name} />
        ) : (
          <View className="flex-1 items-center justify-center opacity-30">
            <Box size={16} strokeWidth={1.5} color={t.foregroundMuted} />
          </View>
        )}
      </View>
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-sm font-medium text-foreground">
          {c.name}
        </Text>
        <View className="mt-0.5 flex-row flex-wrap items-center gap-1.5">
          {c.brandName ? <Text className="text-[11px] text-foreground-muted">{c.brandName}</Text> : null}
          {specs.map(s => (
            <Badge key={s} label={s} size="sm" />
          ))}
        </View>
      </View>
      <View className="min-w-[80px] shrink-0 items-end">
        <Text className="text-sm font-bold text-foreground">{cardPrice(c.displayPrice, c, price => tr('fromPrice', { price }))}</Text>
        <PackNote pack={c.pack} className="text-right" />
        {mrp && mrp > c.displayPrice ? <Text className="text-[11px] text-foreground-muted line-through">{money(mrp)}</Text> : null}
        {announcesReduction(c.displayPrice, mrp, c.discountPct) ? <PriorPriceText compact prior={c.priorPrice} className="text-right" /> : null}
      </View>
      <View className="w-10 shrink-0 items-center">
        {off > 0 ? <Text className="text-xs font-semibold text-accent-600 dark:text-accent-400">-{off}%</Text> : null}
      </View>
      <View className="shrink-0">
        <StockBadge effectiveStock={c.effectiveStock} stockStatus={c.stockStatus ?? ''} />
      </View>
      <ChevronRight size={14} color={t.foregroundMuted} />
    </Pressable>
  )
}

export type TableSort = { sort?: string; dir?: string }

/** A sortable column title: natural direction → flipped → cleared (PRODUCT_TABLE_COLUMNS). */
function ColumnHead({ col, value, onSort, className }: { col: ProductTableColumn; value: TableSort; onSort: (next: TableSort) => void; className: string }) {
  const t = useTokens()
  const tr = useTranslations('mobile.filters')
  // i18n-keys: mobile.filters.columns.*
  const title = tr.has(`columns.${col.key}`) ? tr(`columns.${col.key}`) : col.label
  const state = tableSortState(col.key, value.sort, value.dir)
  const Arrow = state === 'asc' ? ArrowUp : state === 'desc' ? ArrowDown : ArrowUpDown
  return (
    <Pressable
      onPress={() => onSort(nextTableSort(col.key, value.sort, value.dir))}
      accessibilityRole="button"
      accessibilityLabel={tr('sortByColumn', { column: title })}
      accessibilityState={{ selected: !!state }}
      hitSlop={6}
      className={`flex-row items-center gap-1 ${className}`}
    >
      <Text className={`text-[11px] font-semibold uppercase ${state ? 'text-accent-600 dark:text-accent-400' : 'text-foreground-muted'}`} style={{ letterSpacing: 0.5 }}>
        {title}
      </Text>
      <Arrow size={11} color={t.foregroundMuted} style={{ opacity: state ? 1 : 0.4 }} />
    </Pressable>
  )
}

const COLUMN_BOX: Record<ProductTableColumn['key'], string> = {
  name: 'flex-1',
  price: 'min-w-[80px] shrink-0 justify-end',
  discount: 'w-10 shrink-0 justify-center',
  stock: 'shrink-0',
}

export default function ProductTable({ products, sort, onSort }: { products: ListingCard[]; sort: TableSort; onSort: (next: TableSort) => void }) {
  return (
    <Card padded={false} className="overflow-hidden">
      <View className="flex-row items-center gap-3 border-b border-border-default bg-surface-secondary px-4 py-2.5">
        <View className="w-10 shrink-0" />
        {PRODUCT_TABLE_COLUMNS.map(col => (
          <ColumnHead key={col.key} col={col} value={sort} onSort={onSort} className={COLUMN_BOX[col.key]} />
        ))}
        <View className="w-3.5 shrink-0" />
      </View>
      {products.map((p, i) => (
        <TableRow key={p.id} product={p} stripe={i % 2 !== 0} last={i === products.length - 1} />
      ))}
    </Card>
  )
}
