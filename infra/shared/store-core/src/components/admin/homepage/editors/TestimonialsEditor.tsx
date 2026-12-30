'use client'

import { useTranslations } from 'next-intl'
import { configNumber } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  HeadingFields,
  LayoutField,
  LimitField,
  Note,
  Select,
  useSectionBinding,
  type EditorProps,
} from './fields'

const RATINGS = [
  { value: '5', name: 'five' },
  { value: '4', name: 'four' },
  { value: '3', name: 'three' },
  { value: '1', name: 'any' },
]

export default function TestimonialsEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const approved = props.options?.counts.approvedReviews

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.testimonials.eyebrowHint')} />
      <LimitField
        props={props}
        label={t('homepage.editors.testimonials.howMany')}
        hint={t('homepage.editors.testimonials.howManyHint')}
      />
      <Select
        label={t('homepage.editors.testimonials.minRating')}
        value={String(configNumber(section, 'minRating', 4, 5))}
        // i18n-keys: admin.core.homepage.editors.testimonials.ratings.*
        options={RATINGS.map(o => ({ value: o.value, label: t(`homepage.editors.testimonials.ratings.${o.name}`) }))}
        disabled={!canWrite}
        onChange={v => b.saveConfig({ minRating: Number(v) })}
      />
      <LayoutField props={props} />
      {approved === 0 && (
        <Note>{t('homepage.editors.testimonials.noneApproved')}</Note>
      )}
    </Grid>
  )
}
