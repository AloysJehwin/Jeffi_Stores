'use client'

import { useTranslations } from 'next-intl'
import {
  Grid,
  HeadingFields,
  NumberField,
  Text,
  TextArea,
  sectionCopy,
  useCopyHint,
  useSectionBinding,
  type EditorProps,
} from './fields'

export default function BusinessQuotesEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.businessQuotes.eyebrowHint')} />
      <TextArea
        label={t('homepage.editors.shared.subtitle')}
        aiLabel="Subtitle"
        value={section.subtitle ?? d.subtitle ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.subtitle == null && !!d.subtitle)}
        onCommit={b.subtitle}
      />
      <Text
        label={t('homepage.fields.buttonLabel')}
        aiLabel="Button label"
        value={section.cta_label ?? d.ctaLabel ?? ''}
        disabled={!canWrite}
        placeholder={t('homepage.editors.businessQuotes.buttonPlaceholder')}
        hint={hintFor(section.cta_label == null && !!d.ctaLabel, t('homepage.editors.businessQuotes.buttonHint'))}
        maxLength={100}
        onCommit={b.ctaLabel}
      />
      <NumberField
        label={t('homepage.editors.businessQuotes.listed')}
        value={Math.min(b.limit, 10)}
        disabled={!canWrite}
        hint={t('homepage.editors.businessQuotes.listedHint')}
        onCommit={v => b.saveConfig({ limit: Math.min(v, 10) })}
      />
    </Grid>
  )
}
