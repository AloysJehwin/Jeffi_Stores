import { useState } from 'react'
import { I18nManager, View } from 'react-native'
import { Languages } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { LOCALE_INFO, localeStatus, offeredLocales, type Locale } from '@jeffi/i18n'
import { useLocaleStore } from '../../i18n'
import { pickLanguage } from '../../i18n/account'
import { ListRow, ModalSheet, Radio } from '../../ui'
import { ownDirection } from '../../lib/rtl'

// Each name in its own script and direction: العربية reads right to left in an English list, and back.
const nameOf = (code: Locale) => ownDirection(LOCALE_INFO[code].label, LOCALE_INFO[code].dir, I18nManager.isRTL)

/** The app's language: a row showing it, opening a sheet of the store's languages in their own script. */
export default function AppLanguage() {
  const tr = useTranslations('mobile.language')
  const common = useTranslations('common')
  const locale = useLocaleStore(s => s.locale)
  const offered = useLocaleStore(s => s.offered)
  const [open, setOpen] = useState(false)
  // As on the web's language field: only what the store offers, read-only when that is one language. Until the store
  // has said, the live languages: a beta one is a store's choice.
  const codes = offered?.enabled ?? offeredLocales()
  if (codes.length < 2) {
    return <ListRow title={common('language')} subtitle={common('preferredLanguage.single', { language: nameOf(locale) })} icon={Languages} />
  }
  return (
    <>
      <ListRow title={common('language')} subtitle={nameOf(locale)} icon={Languages} onPress={() => setOpen(true)} />
      <ModalSheet open={open} onClose={() => setOpen(false)} title={common('language')} subtitle={tr('subtitle')}>
        <View className="pb-2">
          {codes.map(code => (
            <Radio
              key={code}
              selected={code === locale}
              label={nameOf(code)}
              description={[code === 'en' ? '' : LOCALE_INFO[code].english, localeStatus(code) === 'beta' ? common('languageBeta') : ''].filter(Boolean).join(' · ') || undefined}
              onSelect={() => {
                setOpen(false)
                void pickLanguage(code)
              }}
            />
          ))}
        </View>
      </ModalSheet>
    </>
  )
}
