import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingLines, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { productChannel, type ProductChannel } from '@/lib/channels/product-channels'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

// Loading shapes shared by the channel consoles (Amazon, Merchant, the ads consoles, marketplaces). Server-safe.

/** The RangePresets control with its real labels; the default preset is highlighted. */
export function RangeLoading({ presets = [7, 14, 30, 90], active = 30 }: { presets?: number[]; active?: number }) {
  return (
    <>
      <div className="flex h-control w-fit gap-0.5 rounded-lg border border-border-default bg-surface-elevated p-0.5 max-md:hidden">
        {presets.map(n => (
          <span key={n} className={`flex items-center rounded-md px-3 text-xs font-medium ${n === active ? 'bg-accent-500 text-white' : 'text-foreground-muted'}`}>
            {n}d
          </span>
        ))}
      </div>
      {/* Phones: the select RangePresets shows there. */}
      <span aria-hidden className="h-control w-20 rounded-lg border border-border-default bg-surface-elevated md:hidden" />
    </>
  )
}

/** A titled section holding a table: real heading and column names, rows shimmer. */
export function TableSectionLoading({ title, columns, rows = 5, note, numeric }: { title: string; columns: string[]; rows?: number; note?: string; numeric?: string[] }) {
  return (
    <LoadingSection title={title}>
      {note && <p className="mb-3 text-xs text-foreground-muted">{note}</p>}
      <LoadingTable bare columns={columns} rows={rows} numeric={numeric} />
    </LoadingSection>
  )
}

export const CHANGE_COLUMNS = ['When', 'By', 'Change', 'Result']
export const RUN_COLUMNS = ['Started', 'Job', 'Status', 'Rows', 'Errors']
/** The two lists above in the viewer's language. */
export const changeColumns = (t: T) => [t('channels.col.when'), t('channels.col.by'), t('channels.col.change'), t('channels.col.result')]
export const runColumns = (t: T) => [t('channels.col.started'), t('channels.col.job'), t('channels.col.status'), t('channels.col.rows'), t('channels.col.errors')]

/** The Alerts / Change history / Job runs tabs (ChannelPanels) while they load. */
export function ChannelPanelLoading({ tab }: { tab: 'alerts' | 'changes' | 'runs' }) {
  const t = useTranslations('admin.customers')
  if (tab === 'alerts')
    return (
      <LoadingSection title={t('channels.alerts.title')}>
        <LoadingLines lines={3} />
      </LoadingSection>
    )
  return tab === 'changes' ? <TableSectionLoading title={t('channels.history.title')} columns={changeColumns(t)} /> : <TableSectionLoading title={t('channels.runs.title')} columns={runColumns(t)} />
}

/** The tab "Products" of a seller console (ChannelProducts) while it loads. */
export function ChannelProductsLoading({ channel }: { channel: ProductChannel }) {
  const t = useTranslations('admin.marketing')
  const { name, silent } = productChannel(channel)
  const numeric = [t('amazon.cols.price'), t('amazon.cols.stock')]
  const state = silent ? [] : [t('amazon.cols.state')]
  return (
    <div className="space-y-4">
      {/* i18n-keys: admin.marketing.channelProducts.cards.* */}
      <LoadingKpis labels={(silent ? ['chosen'] : ['chosen', 'live', 'problem', 'waiting']).map(k => t(`channelProducts.cards.${k}`))} />
      <LoadingTable toolbar={6} numeric={numeric} columns={[t('amazon.cols.product'), t('merchant.cols.brand'), t('merchant.cols.category'), ...numeric, ...state, t('channelProducts.on', { channel: name })]} />
    </div>
  )
}
