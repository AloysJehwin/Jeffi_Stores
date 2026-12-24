import { forwardRef, useEffect, useState } from 'react'
import { Pressable, View, type TextInputInstance } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { useTokens } from '../theme'
import { useStoreRegion } from '../stores/regionStore'
import { fitsCountry, phoneCountry, splitPhone, typedNational, type PhoneCountry } from '../lib/phone'
import { Text } from './Text'
import { TextField, type TextFieldProps } from './TextField'
import { CountrySheet, useCountryRows } from './CountrySheet'

type PhoneFieldProps = Omit<TextFieldProps, 'onChangeText' | 'onChange' | 'value'> & { value: string; onChange: (v: string) => void }

/** +91 and a 10-digit number in an Indian store. Elsewhere the number's country and its national digits, kept as
 *  E.164 ('+4915123456789'). */
export const PhoneField = forwardRef<TextInputInstance, PhoneFieldProps>(function PhoneField({ value, onChange, ...props }, ref) {
  const tr = useTranslations('mobile.ui')
  const region = useStoreRegion()
  if (!region.isIndia) return <IntlPhoneField ref={ref} value={value} onChange={onChange} defaultCountry={region.country} {...props} />
  return (
    <TextField
      ref={ref}
      value={value}
      onChangeText={v => onChange(v.replace(/\D/g, '').slice(0, 10))}
      keyboardType="phone-pad"
      textContentType="telephoneNumber"
      autoComplete="tel"
      maxLength={10}
      placeholder={tr('mobilePlaceholder')}
      prefix={
        <View className="mr-3 flex-row items-center border-r border-border-default pr-3">
          <Text className="text-base font-semibold text-foreground-secondary">+91</Text>
        </View>
      }
      {...props}
    />
  )
})

// The web's PhoneInput: a calling code picked from every country and the national number, typed or pasted in any form.
const IntlPhoneField = forwardRef<TextInputInstance, PhoneFieldProps & { defaultCountry: string }>(function IntlPhoneField(
  { value, onChange, defaultCountry, error, placeholder: _indianPlaceholder, maxLength: _indianMax, keyboardType: _keys, ...props },
  ref,
) {
  const tr = useTranslations('mobile.ui')
  const t = useTokens()
  const rows = useCountryRows()
  const initial = splitPhone(value, defaultCountry)
  const [iso, setIso] = useState(initial.country.iso)
  const [national, setNational] = useState(initial.national)
  const [open, setOpen] = useState(false)
  // Follow outside changes (a form filled after load) without fighting the typing.
  useEffect(() => {
    const next = splitPhone(value, iso)
    if (`+${next.country.code}${next.national}` !== `+${phoneCountry(iso).code}${national}`) {
      setIso(next.country.iso)
      setNational(next.national)
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  const country = phoneCountry(iso)
  const name = rows.find(r => r.code === country.iso)?.name ?? country.name
  const emit = (c: PhoneCountry, n: string) => onChange(n ? `+${c.code}${n}` : '')
  const short = national !== '' && !fitsCountry(country, national)
  return (
    <>
      <TextField
        ref={ref}
        value={national}
        onChangeText={text => {
          const n = typedNational(text, country)
          setNational(n)
          emit(country, n)
        }}
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        placeholder={country.example}
        error={error ?? (short ? tr('country.phoneLength', { country: name }) : null)}
        prefix={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('country.codeLabel', { country: name, code: country.code })}
            hitSlop={8}
            onPress={() => setOpen(true)}
            className="mr-3 flex-row items-center gap-1 border-r border-border-default pr-3"
          >
            <Text className="text-base font-semibold text-foreground-secondary">+{country.code}</Text>
            <ChevronDown size={14} color={t.foregroundMuted} />
          </Pressable>
        }
        {...props}
      />
      <CountrySheet
        open={open}
        onClose={() => setOpen(false)}
        title={tr('country.codeTitle')}
        value={country.iso}
        callingCodes
        onPick={code => {
          setOpen(false)
          setIso(code)
          emit(phoneCountry(code), national)
        }}
      />
    </>
  )
})
