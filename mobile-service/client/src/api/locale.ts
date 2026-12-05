import { isLocale, type Locale } from '@jeffi/i18n'
import { api } from './client'

// mobile-service's own route: the signed-in account's preferred_locale, which its emails and messages follow.
export const getAccountLocale = () => api<{ locale: string | null }>('/v1/app/locale').then(r => (isLocale(r.locale) ? r.locale : null))
export const putAccountLocale = (locale: Locale) => api<{ locale: Locale }>('/v1/app/locale', { method: 'PUT', body: JSON.stringify({ locale }) })
