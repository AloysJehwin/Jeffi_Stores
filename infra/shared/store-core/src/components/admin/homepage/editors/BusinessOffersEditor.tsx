'use client'

import { useTranslations } from 'next-intl'
import { businessOffersConfig, configIds } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  HeadingFields,
  LayoutField,
  Note,
  NumberField,
  Select,
  VisitorField,
  useSectionBinding,
  type EditorProps,
} from './fields'
import ProductPickerField from './ProductPickerField'

export default function BusinessOffersEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const picked = configIds(section, 'productIds')
  // What the admin chose, even before any product is picked (the storefront treats that as automatic).
  const source = section.config?.source === 'picked' ? 'picked' : 'auto'

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.businessOffers.eyebrowHint')} />
      <Select
        label={t('homepage.editors.shared.products')}
        value={source}
        options={[
          { value: 'auto', label: t('homepage.editors.businessOffers.sources.auto') },
          { value: 'picked', label: t('homepage.editors.businessOffers.sources.picked') },
        ]}
        disabled={!canWrite}
        // i18n-keys: admin.core.homepage.editors.businessOffers.sourceHints.*
        hint={t(`homepage.editors.businessOffers.sourceHints.${source}`)}
        onChange={v => b.saveConfig({ source: v })}
      />
      <NumberField
        label={t('homepage.editors.shared.howManyProducts')}
        value={businessOffersConfig(section).limit}
        disabled={!canWrite}
        hint={t('homepage.editors.businessOffers.limitHint')}
        onCommit={v => b.saveConfig({ limit: Math.min(v, 24) })}
      />
      <LayoutField props={props} />
      <VisitorField props={props} />
      {source === 'picked' && (
        <ProductPickerField
          label={t('homepage.editors.businessOffers.productsToShow')}
          ids={picked}
          multiple
          max={24}
          disabled={!canWrite}
          onCommit={ids => b.saveConfig({ productIds: ids })}
        />
      )}
      {source === 'picked' && picked.length === 0 && (
        <Note>{t('homepage.editors.businessOffers.pickOne')}</Note>
      )}
    </Grid>
  )
}
