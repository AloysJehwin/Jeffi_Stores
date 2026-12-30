'use client'

import { useTranslations } from 'next-intl'
import { Grid, Note, Text, sectionCopy, useCopyHint, useSectionBinding, type EditorProps } from './fields'

export default function FeaturedForYouEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)

  return (
    <Grid>
      <Note>{t('homepage.editors.featuredForYou.note')}</Note>
      <Text
        label={t('homepage.fields.heading')}
        aiLabel="Heading"
        value={section.title ?? d.title ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.title == null && !!d.title)}
        onCommit={b.title}
      />
    </Grid>
  )
}
