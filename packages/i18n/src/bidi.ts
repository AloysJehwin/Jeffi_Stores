import { localeDir } from './config'

// Unicode isolates for places where only text goes (an option's label, a value inside a sentence): they keep a value's
// own direction inside right-to-left text. In every other language the value comes back as it is.
const isolated = (mark: string, value: string, locale: string) => (value && localeDir(locale) === 'rtl' ? `${mark}${value}\u2069` : value)

/** A code, a phone number or a dialling code: always left to right. */
export const ltrText = (value: string, locale: string) => isolated('\u2066', value, locale)

/** An address or a name: whichever way its own words read. */
export const ownWayText = (value: string, locale: string) => isolated('\u2068', value, locale)
