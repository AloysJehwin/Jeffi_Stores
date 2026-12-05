import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { textKey } from '../workflows/node-text'

// A run's codes and times in the viewer's language; an unknown code shows as it is.
// i18n-keys: controller.workflows.runs.status.*
// i18n-keys: controller.workflows.runs.statusName.*
// i18n-keys: controller.workflows.runs.stepStatus.*
// i18n-keys: controller.workflows.runs.source.*
// i18n-keys: controller.workflows.runs.sourceName.*
// i18n-keys: controller.workflows.runs.logLevel.*
// i18n-keys: controller.workflows.runs.logKind.*
// i18n-keys: controller.workflows.runs.branchStatus.*
// i18n-keys: controller.workflows.runs.eventStatus.*

type Translate = { (key: string): string; has(key: string): boolean }

export function useRunText() {
  const t = useTranslations('controller.workflows.runs')
  const locale = useLocale()
  return useMemo(() => {
    const words = t as unknown as Translate
    const f = createFormatters(locale)
    const code = (group: string) => (value: string) => {
      const key = `${group}.${textKey(value)}`
      return value && words.has(key) ? words(key) : value
    }
    return {
      when: (value: string | null | undefined): string => (value ? f.date(value, { dateStyle: 'medium', timeStyle: 'short' }) : '-'),
      status: code('status'),
      statusName: code('statusName'),
      stepStatus: code('stepStatus'),
      source: code('source'),
      sourceName: code('sourceName'),
      logLevel: code('logLevel'),
      logKind: code('logKind'),
      branchStatus: code('branchStatus'),
      eventStatus: code('eventStatus'),
    }
  }, [t, locale])
}
