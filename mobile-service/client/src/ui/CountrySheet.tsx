import { useMemo, useState } from 'react'
import { Keyboard, Pressable, View } from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import { useLocale, useTranslations } from 'use-intl'
import { COUNTRIES } from '@jeffi/i18n'
import { useTokens } from '../theme'
import { Text } from './Text'
import { FieldFrame, Label, TextField } from './TextField'
import { ModalSheet } from './ModalSheet'
import { cn } from './cn'
import { haptic } from './haptics'

// Every country, named in the app's language and searchable: the address form's country and the phone field's
// calling code (the web's CountrySelect and PhoneInput pickers).

export interface CountryRow {
  code: string
  name: string
  callingCode: string
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

type RegionNames = { of: (code: string) => string | undefined }

/** Every country, sorted by its name in the app's language; English names where the engine has no display names. */
export function useCountryRows(): CountryRow[] {
  const locale = useLocale()
  return useMemo(() => {
    let names: RegionNames | null = null
    try {
      const DisplayNames = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: 'region' }) => RegionNames }).DisplayNames
      names = DisplayNames ? new DisplayNames([locale], { type: 'region' }) : null
    } catch {
      names = null
    }
    return Object.values(COUNTRIES)
      .map(c => ({ code: c.code, name: names?.of(c.code) || c.english, callingCode: c.callingCode }))
      .sort((a, b) => a.name.localeCompare(b.name, locale))
  }, [locale])
}

/** A sheet of every country with a search box; with `callingCodes`, each row shows its code and a search may use it. */
export function CountrySheet({
  open,
  onClose,
  title,
  value,
  onPick,
  callingCodes,
}: {
  open: boolean
  onClose: () => void
  title: string
  value: string
  onPick: (code: string) => void
  callingCodes?: boolean
}) {
  const t = useTokens()
  const tr = useTranslations('mobile.ui.country')
  const rows = useCountryRows()
  const [query, setQuery] = useState('')
  const q = fold(query.trim()).replace(/^\+/, '')
  const shown = q ? rows.filter(r => fold(r.name).includes(q) || r.code.toLowerCase() === q || (!!callingCodes && r.callingCode.startsWith(q))) : rows
  const close = () => {
    setQuery('')
    onClose()
  }
  return (
    <ModalSheet open={open} onClose={close} title={title}>
      <View className="gap-3">
        <TextField value={query} onChangeText={setQuery} placeholder={tr('search')} accessibilityLabel={tr('search')} autoCorrect={false} clearable />
        <View className="-mx-2">
          {shown.map(r => {
            const on = r.code === value
            return (
              <Pressable
                key={r.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={callingCodes ? `${r.name} +${r.callingCode}` : r.name}
                onPress={() => {
                  haptic.select()
                  setQuery('')
                  onPick(r.code)
                }}
                className={cn('min-h-[52px] flex-row items-center gap-3 rounded-field px-3 py-3', on ? 'bg-accent-50 dark:bg-accent-900/20' : 'active:bg-surface-secondary')}
              >
                <Text className={cn('flex-1 text-base', on ? 'font-bold text-accent-700 dark:text-accent-300' : 'text-foreground')}>{r.name}</Text>
                {callingCodes ? <Text className="text-sm text-foreground-muted">+{r.callingCode}</Text> : null}
                {on ? <Check size={18} color={t.accent600} strokeWidth={2.6} /> : null}
              </Pressable>
            )
          })}
          {shown.length === 0 ? <Text className="px-3 py-3 text-sm text-foreground-muted">{tr('noMatch')}</Text> : null}
        </View>
      </View>
    </ModalSheet>
  )
}

/** A field showing the chosen country that opens the sheet. */
export function CountryField({ label, value, onChange, required }: { label: string; value: string; onChange: (code: string) => void; required?: boolean }) {
  const t = useTokens()
  const rows = useCountryRows()
  const [open, setOpen] = useState(false)
  const name = rows.find(r => r.code === value)?.name ?? value
  return (
    <View>
      <Label required={required}>{label}</Label>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${name}`}
        onPress={() => {
          Keyboard.dismiss()
          setOpen(true)
        }}
      >
        <FieldFrame focused={open}>
          <Text numberOfLines={1} className="flex-1 text-base text-foreground">
            {name}
          </Text>
          <ChevronDown size={18} color={open ? t.accent500 : t.foregroundMuted} />
        </FieldFrame>
      </Pressable>
      <CountrySheet
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        value={value}
        onPick={code => {
          setOpen(false)
          onChange(code)
        }}
      />
    </View>
  )
}
