import type { Formatters, Translate } from '@jeffi/i18n'

// A workflow's {{n}} values for a template copy in the recipient's language: dates that $date() wrote in English and
// the stock phrases the shipped workflows pass. Names, codes, links and amounts go as written.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_RE = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})(?:, (\d{1,2}):(\d{2}) ([AP]M))?$/
const DAY: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }
const DAY_TIME: Intl.DateTimeFormatOptions = { ...DAY, hour: 'numeric', minute: '2-digit' }

/** "DD MMM YYYY[, hh:mm A]" in the formatters' language, at the wall-clock time it was written in; null for anything else. */
export function localDate(value: string, f: Formatters): string | null {
  const m = DATE_RE.exec(value.trim())
  const month = m ? MONTHS.indexOf(m[2]) : -1
  if (!m || month < 0) return null
  const hour = m[4] ? (Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0) : 0
  const at = Date.UTC(Number(m[3]), month, Number(m[1]), hour, Number(m[5] ?? 0))
  return f.date(at, m[4] ? DAY_TIME : DAY) || null
}

export function localValue(value: string, t: Translate, f: Formatters): string {
  const v = value.trim()
  if (v === 'in one hour') return t('workflow.inAnHour')
  if (v === 'your items') return t('workflow.yourItems')
  const tomorrow = /^tomorrow, (.+)$/.exec(v)
  if (tomorrow) return t('workflow.tomorrow', { when: localDate(tomorrow[1], f) ?? tomorrow[1] })
  return localDate(v, f) ?? value
}

export const localValues = (values: Record<string, string>, t: Translate, f: Formatters): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, localValue(v, t, f)]))
