'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { configIds } from '@/lib/catalog/homepage-sections'
import {
  CtaFields,
  Grid,
  HeadingFields,
  LayoutField,
  LimitField,
  Note,
  useSectionBinding,
  type EditorProps,
} from './fields'
import ProductPickerField from './ProductPickerField'

export default function BundleSpotlightEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const india = useStoreIsIndia()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const picked = configIds(section, 'productIds')
  const bundles = props.options?.counts.bundles

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.bundleSpotlight.eyebrowHint')} />
      <LimitField
        props={props}
        label={t('homepage.editors.shared.howManyProducts')}
        hint={india ? t('homepage.editors.bundleSpotlight.savingHint') : t('homepage.abroad.savingHint')}
      />
      <LayoutField props={props} />
      <div />
      <ProductPickerField
        label={t('homepage.editors.bundleSpotlight.pick')}
        ids={picked}
        multiple
        disabled={!canWrite}
        hint={
          bundles === undefined
            ? t('homepage.editors.bundleSpotlight.pickHint')
            : t('homepage.editors.bundleSpotlight.pickHintCount', { count: bundles })
        }
        onCommit={ids => b.saveConfig({ productIds: ids })}
      />
      <CtaFields props={props} hint={t('homepage.editors.shared.optionalHideButton')} />
      {picked.length === 0 && bundles === 0 && (
        <Note>{t('homepage.editors.bundleSpotlight.none')}</Note>
      )}
    </Grid>
  )
}
