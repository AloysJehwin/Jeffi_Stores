'use client'

import { useTranslations } from 'next-intl'
import { configNumber } from '@/lib/catalog/homepage-sections'
import {
  CtaFields,
  Grid,
  HeadingFields,
  LayoutField,
  LimitField,
  NumberField,
  useSectionBinding,
  type EditorProps,
} from './fields'

export default function BackInStockEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.backInStock.eyebrowHint')} />
      <NumberField
        label={t('homepage.editors.backInStock.days')}
        value={configNumber(section, 'days', 14, 90)}
        disabled={!canWrite}
        hint={t('homepage.editors.backInStock.daysHint')}
        onCommit={v => b.saveConfig({ days: Math.min(v, 90) })}
      />
      <LimitField props={props} label={t('homepage.editors.shared.howManyProducts')} />
      <LayoutField props={props} />
      <CtaFields props={props} hint={t('homepage.editors.shared.optionalHideButton')} />
    </Grid>
  )
}
