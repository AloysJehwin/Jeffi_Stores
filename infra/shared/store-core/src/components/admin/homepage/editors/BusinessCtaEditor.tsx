'use client'

import { useTranslations } from 'next-intl'
import { CtaFields, Grid, Text, TextArea, sectionCopy, useCopyHint, useSectionBinding, type EditorProps } from './fields'

export default function BusinessCtaEditor(props: EditorProps) {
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
      <TextArea
        label={t('homepage.editors.shared.subtitle')}
        aiLabel="Subtitle"
        value={section.subtitle ?? d.subtitle ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.subtitle == null && !!d.subtitle, t('homepage.editors.businessCta.subtitleHint'))}
        onCommit={b.subtitle}
      />
      <CtaFields
        props={props}
        urlPlaceholder={t('homepage.editors.businessCta.urlPlaceholder')}
        hint={t('homepage.editors.businessCta.ctaHint')}
      />
    </Grid>
  )
}
