'use client'

import { useTranslations } from 'next-intl'
import {
  CtaFields,
  DateTimeField,
  Grid,
  HeadingFields,
  LimitField,
  Note,
  useSectionBinding,
  type EditorProps,
} from './fields'

export default function DealOfTheDayEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)
  const countdownEndsAt = b.str('countdownEndsAt')

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.dealOfTheDay.eyebrowHint')} />
      <LimitField
        props={props}
        label={t('homepage.editors.dealOfTheDay.howMany')}
        hint={t('homepage.editors.dealOfTheDay.howManyHint')}
      />

      <DateTimeField
        label={t('homepage.editors.shared.countdownEnds')}
        value={countdownEndsAt || null}
        disabled={!canWrite}
        placeholder={t('homepage.editors.shared.noCountdown')}
        hint={t('homepage.editors.dealOfTheDay.countdownHint')}
        onCommit={v => b.saveConfig({ countdownEndsAt: v })}
      />

      <CtaFields props={props} hint={t('homepage.editors.shared.usually', { path: '/products?onSale=1' })} />

      {countdownEndsAt && Date.parse(countdownEndsAt) < Date.now() && (
        <Note>{t('homepage.editors.dealOfTheDay.past')}</Note>
      )}
    </Grid>
  )
}
