'use client'

import { useTranslations } from 'next-intl'
import { configNumber, productSource } from '@/lib/catalog/homepage-sections'
import {
  CtaFields,
  Grid,
  HeadingFields,
  LayoutField,
  LimitField,
  Note,
  NumberField,
  Select,
  ToggleField,
  useSectionBinding,
  type EditorProps,
  type SectionOptions,
} from './fields'

const SOURCES = ['featured', 'new_arrivals', 'best_sellers', 'on_sale', 'category']

function availableCount(source: string, options?: SectionOptions): number | undefined {
  const counts = options?.counts
  if (!counts) return undefined
  const available: Record<string, number | undefined> = {
    featured: counts.featured,
    new_arrivals: counts.newArrivals,
    best_sellers: counts.bestSellers,
    on_sale: counts.onSale,
  }
  return available[source]
}

export default function ProductRowEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const source = productSource(section)
  const available = availableCount(source, props.options)
  // i18n-keys: admin.core.homepage.editors.productRow.sourceHints.*
  const sourceNote = t(`homepage.editors.productRow.sourceHints.${source}`)
  const sourceHint =
    available === undefined ? sourceNote : `${sourceNote} ${t('homepage.editors.productRow.available', { count: available })}`

  return (
    <Grid>
      <Select
        label={t('homepage.editors.shared.products')}
        value={source}
        // i18n-keys: admin.core.homepage.editors.productRow.sources.*
        options={SOURCES.map(value => ({ value, label: t(`homepage.editors.productRow.sources.${value}`) }))}
        disabled={!canWrite}
        hint={sourceHint}
        onChange={v => b.saveConfig({ source: v })}
      />

      {source === 'category' ? (
        <Select
          label={t('homepage.editors.shared.category')}
          value={b.str('categorySlug')}
          options={props.options?.categories ?? []}
          placeholder={t('homepage.editors.shared.chooseCategory')}
          disabled={!canWrite}
          onChange={v => b.saveConfig({ categorySlug: v || null })}
        />
      ) : (
        <div />
      )}

      <LimitField props={props} />
      <LayoutField props={props} />

      <ToggleField
        label={t('homepage.editors.productRow.justLanded')}
        checked={section.config?.justLanded === true}
        disabled={!canWrite}
        hint={t('homepage.editors.productRow.justLandedHint')}
        onChange={v => b.saveConfig({ justLanded: v })}
      />
      {section.config?.justLanded === true ? (
        <NumberField
          label={t('homepage.editors.productRow.newDays')}
          value={configNumber(section, 'newWithinDays', 30, 365)}
          disabled={!canWrite}
          onCommit={v => b.saveConfig({ newWithinDays: Math.min(v, 365) })}
        />
      ) : (
        <div />
      )}

      <HeadingFields props={props} eyebrowHint={t('homepage.editors.productRow.eyebrowHint')} />
      <CtaFields props={props} />

      {source === 'category' && !b.str('categorySlug') && (
        <Note>{t('homepage.editors.productRow.noCategory')}</Note>
      )}
    </Grid>
  )
}
