import { useState } from 'react'
import { View } from 'react-native'
import { Languages } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { LOCALE_INFO, LOCALES } from '@jeffi/i18n'
import { useLocaleStore } from '../../i18n'
import { pickLanguage } from '../../i18n/account'
import { ListRow, ModalSheet, Radio } from '../../ui'

/** The app's language: a row showing it, opening a sheet of languages in their own script. */
export default function AppLanguage() {
  const tr = useTranslations('mobile.language')
  const common = useTranslations('common')
  const locale = useLocaleStore(s => s.locale)
  const [open, setOpen] = useState(false)
  return (
    <>
      <ListRow title={common('language')} subtitle={LOCALE_INFO[locale].label} icon={Languages} onPress={() => setOpen(true)} />
      <ModalSheet open={open} onClose={() => setOpen(false)} title={common('language')} subtitle={tr('subtitle')}>
        <View className="pb-2">
          {LOCALES.map(code => (
            <Radio
              key={code}
              selected={code === locale}
              label={LOCALE_INFO[code].label}
              description={code === 'en' ? undefined : LOCALE_INFO[code].english}
              onSelect={() => {
                setOpen(false)
                pickLanguage(code)
              }}
            />
          ))}
        </View>
      </ModalSheet>
    </>
  )
}
