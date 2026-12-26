'use client'

import { ChevronDown, ChevronUp } from 'lucide-react'
import { useTranslations } from 'next-intl'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import {
  FEED_AUTO_LOADS_MAX,
  FEED_LOADINGS,
  FEED_MAX_BANDS,
  FEED_MAX_CATEGORIES,
  FEED_MAX_ROWS,
  FEED_MIXES,
  FEED_ROWS_PER_LOAD_MAX,
  FEED_ROW_SIZE_RANGE,
  feedBands,
  feedKindRows,
  homeFeedConfig,
  type FeedKind,
} from '@/lib/catalog/home-feed-config'
import { CtaFields, Grid, LABEL_CLASS, Note, NumberField, Select, Text, ToggleField, useSectionBinding, type EditorProps } from './fields'

const [MIN_ROW, MAX_ROW] = FEED_ROW_SIZE_RANGE

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="pt-3 border-t border-border-default space-y-3">
      <div>
        <p className="text-xs font-semibold text-foreground">{title}</p>
        {hint && <p className="text-[11px] text-foreground-muted mt-0.5">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

/** The endless homepage feed: which rows it shows and in what order, how they rotate and how they load. */
export default function HomeFeedEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const region = useStoreConfig().region
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const c = homeFeedConfig(section)
  const rows = feedKindRows(section)
  const categories = props.options?.topCategories ?? []
  const off = !canWrite
  const shows = (...kinds: FeedKind[]) => kinds.some(k => c.kinds.includes(k))

  const saveRows = (next: typeof rows) => b.saveConfig({ order: next.map(r => r.kind), off: next.filter(r => !r.on).map(r => r.kind) })
  function move(index: number, delta: number) {
    const next = [...rows]
    const [row] = next.splice(index, 1)
    next.splice(index + delta, 0, row)
    saveRows(next)
  }
  const toggleCategory = (id: string) =>
    b.saveConfig({ categoryIds: c.categoryIds.includes(id) ? c.categoryIds.filter(x => x !== id) : [...c.categoryIds, id].slice(0, FEED_MAX_CATEGORIES) })

  // i18n-keys: admin.core.homepage.editors.homeFeed.mixes.*
  const mixes = FEED_MIXES.map(v => ({ value: v, label: t(`homepage.editors.homeFeed.mixes.${v}`) }))

  return (
    <div className="space-y-4">
      <Grid>
        <Note>{t('homepage.editors.homeFeed.note')}</Note>
        <div className="sm:col-span-2">
          <Text
            label={t('homepage.fields.heading')}
            aiLabel="Heading"
            value={section.title ?? ''}
            disabled={off}
            hint={t('homepage.editors.homeFeed.headingHint')}
            maxLength={255}
            onCommit={b.title}
          />
        </div>
      </Grid>

      <Group title={t('homepage.editors.homeFeed.rows')} hint={t('homepage.editors.homeFeed.rowsHint')}>
        <ul className="space-y-1.5">
          {rows.map(({ kind, on }, i) => {
            // i18n-keys: admin.core.homepage.editors.homeFeed.kinds.*
            const name = t(`homepage.editors.homeFeed.kinds.${kind}`)
            return (
              <li key={kind} className="flex items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 max-md:min-h-control">
                <span className={`min-w-0 flex-1 text-sm ${on ? 'text-foreground' : 'text-foreground-muted'}`}>{name}</span>
                <IconButton icon={ChevronUp} label={t('homepage.editors.homeFeed.moveUp', { name })} size="sm" disabled={off || i === 0} onClick={() => move(i, -1)} />
                <IconButton icon={ChevronDown} label={t('homepage.editors.homeFeed.moveDown', { name })} size="sm" disabled={off || i === rows.length - 1} onClick={() => move(i, 1)} />
                <Toggle size="sm" ariaLabel={name} checked={on} disabled={off} onChange={v => saveRows(rows.map(r => (r.kind === kind ? { kind, on: v } : r)))} />
              </li>
            )
          })}
        </ul>
        {!c.kinds.length && <Note>{t('homepage.editors.homeFeed.noRows')}</Note>}
        {shows('category', 'picks', 'tiles') && (
          <div>
            <span className={LABEL_CLASS}>{t('homepage.editors.homeFeed.categories')}</span>
            <p className="text-[11px] text-foreground-muted mb-2">
              {c.categoryIds.length ? t('homepage.editors.homeFeed.categoriesPicked', { count: c.categoryIds.length }) : t('homepage.editors.homeFeed.categoriesAll')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto">
              {categories.map(cat => {
                const position = c.categoryIds.indexOf(cat.value)
                return (
                  <label
                    key={cat.value}
                    className="flex items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 max-md:min-h-control text-sm text-foreground cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={position >= 0}
                      disabled={off || (position < 0 && c.categoryIds.length >= FEED_MAX_CATEGORIES)}
                      onChange={() => toggleCategory(cat.value)}
                      className="accent-accent-500"
                    />
                    <span className="min-w-0 flex-1 break-words">{cat.label}</span>
                    {position >= 0 && <span className="text-[11px] text-foreground-muted tabular-nums">{position + 1}</span>}
                  </label>
                )
              })}
            </div>
          </div>
        )}
        {shows('price') && (
          <Text
            label={t('homepage.editors.homeFeed.bands')}
            value={c.bands.join(', ')}
            disabled={off}
            ai={false}
            hint={region && !region.isIndia ? t('homepage.abroad.bandsHint', { currency: region.currency, max: FEED_MAX_BANDS }) : t('homepage.editors.homeFeed.bandsHint', { max: FEED_MAX_BANDS })}
            onCommit={v => b.saveConfig({ bands: feedBands(v) })}
          />
        )}
      </Group>

      <Group title={t('homepage.editors.homeFeed.rotation')} hint={t('homepage.editors.homeFeed.rotationHint')}>
        {/* Dropdowns take the whole width: the Site Builder's panel is too narrow for two. */}
        <div className="space-y-3">
          <Select label={t('homepage.editors.homeFeed.rowOrder')} value={c.rowOrder} options={mixes} disabled={off} onChange={v => b.saveConfig({ rowOrder: v })} />
          <Select label={t('homepage.editors.homeFeed.productOrder')} value={c.productOrder} options={mixes} disabled={off} onChange={v => b.saveConfig({ productOrder: v })} />
        </div>
        <ToggleField
          label={t('homepage.editors.homeFeed.repeat')}
          hint={t('homepage.editors.homeFeed.repeatHint')}
          checked={c.repeat}
          disabled={off}
          onChange={v => b.saveConfig({ repeat: v })}
        />
      </Group>

      <Group title={t('homepage.editors.homeFeed.scrolling')}>
        <Select
          label={t('homepage.editors.homeFeed.loading')}
          value={c.loading}
          // i18n-keys: admin.core.homepage.editors.homeFeed.loadings.*
          options={FEED_LOADINGS.map(v => ({ value: v, label: t(`homepage.editors.homeFeed.loadings.${v}`) }))}
          disabled={off}
          hint={c.loading === 'auto' ? t('homepage.editors.homeFeed.autoHint') : undefined}
          onChange={v => b.saveConfig({ loading: v })}
        />
        <Grid>
          {c.loading === 'mixed' && (
            <NumberField
              label={t('homepage.editors.homeFeed.autoLoads')}
              value={c.autoLoads}
              max={FEED_AUTO_LOADS_MAX}
              disabled={off}
              hint={t('homepage.editors.homeFeed.autoLoadsHint', { rows: c.autoLoads * c.rowsPerLoad })}
              onCommit={v => b.saveConfig({ autoLoads: v })}
            />
          )}
          <NumberField
            label={t('homepage.editors.homeFeed.rowsPerLoad')}
            value={c.rowsPerLoad}
            max={FEED_ROWS_PER_LOAD_MAX}
            disabled={off}
            hint={t('homepage.editors.homeFeed.upTo', { max: FEED_ROWS_PER_LOAD_MAX })}
            onCommit={v => b.saveConfig({ rowsPerLoad: v })}
          />
          <NumberField
            label={t('homepage.editors.homeFeed.rowSize')}
            value={c.rowSize}
            min={MIN_ROW}
            max={MAX_ROW}
            disabled={off}
            hint={t('homepage.editors.homeFeed.between', { min: MIN_ROW, max: MAX_ROW })}
            onCommit={v => b.saveConfig({ rowSize: v })}
          />
          <NumberField
            label={t('homepage.editors.homeFeed.maxRows')}
            value={c.maxRows}
            max={FEED_MAX_ROWS}
            disabled={off}
            hint={t('homepage.editors.homeFeed.maxRowsHint', { max: FEED_MAX_ROWS })}
            onCommit={v => b.saveConfig({ maxRows: v })}
          />
        </Grid>
      </Group>

      <Group title={t('homepage.editors.homeFeed.details')}>
        <ToggleField
          label={t('homepage.editors.homeFeed.soldOut')}
          hint={t('homepage.editors.homeFeed.soldOutHint')}
          checked={c.soldOut}
          disabled={off}
          onChange={v => b.saveConfig({ soldOut: v })}
        />
        <ToggleField label={t('homepage.editors.homeFeed.backToTop')} checked={c.backToTop} disabled={off} onChange={v => b.saveConfig({ backToTop: v })} />
        <ToggleField
          label={t('homepage.editors.homeFeed.endButton')}
          hint={t('homepage.editors.homeFeed.endButtonHint')}
          checked={c.browseAll}
          disabled={off}
          onChange={v => b.saveConfig({ browseAll: v })}
        />
        {c.browseAll && (
          <Grid>
            <CtaFields props={props} />
          </Grid>
        )}
      </Group>
    </div>
  )
}
