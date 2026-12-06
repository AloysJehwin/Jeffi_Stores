'use client'

import { useTranslations } from 'next-intl'
import { configNumber } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  LimitField,
  NumberField,
  Text,
  sectionCopy,
  useCopyHint,
  useSectionBinding,
  type EditorProps,
} from './fields'

export default function RecentlyViewedEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)

  return (
    <Grid>
      <Text
        label={t('homepage.fields.heading')}
        aiLabel="Heading"
        value={section.title ?? d.title ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.title == null && !!d.title)}
        onCommit={b.title}
      />
      <LimitField props={props} label={t('homepage.editors.shared.howManyProducts')} />
      <NumberField
        label={t('homepage.editors.recentlyViewed.minViews')}
        value={configNumber(section, 'minItems', 2, 12)}
        disabled={!canWrite}
        hint={t('homepage.editors.recentlyViewed.minViewsHint')}
        onCommit={v => b.saveConfig({ minItems: Math.min(v, 12) })}
      />
    </Grid>
  )
}
