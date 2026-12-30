'use client'

import { useTranslations } from 'next-intl'
import { configId } from '@/lib/catalog/homepage-sections'
import {
  DateTimeField,
  Grid,
  HeadingFields,
  Note,
  Text,
  sectionCopy,
  useCopyHint,
  useSectionBinding,
  type EditorProps,
} from './fields'
import ProductPickerField from './ProductPickerField'

export default function CountdownDealEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)
  const productId = configId(section, 'productId')
  const endsAt = b.str('endsAt')

  return (
    <Grid>
      <ProductPickerField
        label={t('homepage.editors.countdownDeal.dealProduct')}
        ids={productId ? [productId] : []}
        disabled={!canWrite}
        hint={t('homepage.editors.countdownDeal.dealHint')}
        onCommit={ids => b.saveConfig({ productId: ids[0] ?? null })}
      />
      <DateTimeField
        label={t('homepage.editors.shared.countdownEnds')}
        value={endsAt || null}
        disabled={!canWrite}
        placeholder={t('homepage.editors.shared.noCountdown')}
        hint={t('homepage.editors.countdownDeal.timerHint')}
        onCommit={v => b.saveConfig({ endsAt: v })}
      />
      <Text
        label={t('homepage.fields.buttonLabel')}
        aiLabel="Button label"
        value={section.cta_label ?? d.ctaLabel ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.cta_label == null && !!d.ctaLabel, t('homepage.editors.shared.opensProduct'))}
        onCommit={b.ctaLabel}
      />
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.countdownDeal.eyebrowHint')} />

      {!productId && <Note>{t('homepage.editors.shared.pickProductHidden')}</Note>}
      {endsAt && Date.parse(endsAt) < Date.now() && (
        <Note>{t('homepage.editors.countdownDeal.ended')}</Note>
      )}
    </Grid>
  )
}
