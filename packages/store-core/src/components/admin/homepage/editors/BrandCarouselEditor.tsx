'use client'

import { useTranslations } from 'next-intl'
import { CtaFields, Grid, HeadingFields, LayoutField, LimitField, type EditorProps } from './fields'

export default function BrandCarouselEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.brandCarousel.eyebrowHint')} />
      <LimitField
        props={props}
        label={t('homepage.editors.brandCarousel.howMany')}
        hint={t('homepage.editors.brandCarousel.howManyHint')}
      />
      <LayoutField props={props} />
      <CtaFields props={props} hint={t('homepage.editors.shared.usually', { path: '/brands' })} />
    </Grid>
  )
}
