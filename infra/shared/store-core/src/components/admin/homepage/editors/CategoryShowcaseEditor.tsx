'use client'

import { useTranslations } from 'next-intl'
import { CtaFields, Grid, HeadingFields, LayoutField, LimitField, type EditorProps } from './fields'

export default function CategoryShowcaseEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.categoryShowcase.eyebrowHint')} />
      <LimitField
        props={props}
        label={t('homepage.editors.shared.howManyCategories')}
        hint={t('homepage.editors.categoryShowcase.limitHint')}
      />
      <LayoutField props={props} />
      <CtaFields props={props} hint={t('homepage.editors.shared.usually', { path: '/categories' })} />
    </Grid>
  )
}
