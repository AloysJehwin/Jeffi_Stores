import { localeDir } from '@jeffi/i18n'
import { isolateLtr } from '../lib/rtl'
import { currentLocale } from './store'

/** An amount, order number, phone, code or address that must read left to right in the app's language (lib/rtl). */
export const ltr = (value: string | number | null | undefined) => isolateLtr(value, localeDir(currentLocale()) === 'rtl')
