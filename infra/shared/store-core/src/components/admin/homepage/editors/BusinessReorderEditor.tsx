'use client'

import { useTranslations } from 'next-intl'
import { Grid, HeadingFields, LayoutField, NumberField, VisitorField, useSectionBinding, type EditorProps } from './fields'

export default function BusinessReorderEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const b = useSectionBinding(props)

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.businessReorder.eyebrowHint')} />
      <NumberField
        label={t('homepage.editors.shared.howManyProducts')}
        value={Math.min(Math.max(b.limit, 4), 12)}
        min={4}
        disabled={!props.canWrite}
        hint={t('homepage.editors.businessReorder.limitHint')}
        onCommit={v => b.saveConfig({ limit: Math.min(v, 12) })}
      />
      <LayoutField props={props} />
      <VisitorField props={props} />
    </Grid>
  )
}
