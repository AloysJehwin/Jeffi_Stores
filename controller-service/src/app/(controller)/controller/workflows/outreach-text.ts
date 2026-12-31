import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { flagWords } from '@controller/lib/outreach/flags'
import {
  AGENT_STATUS_LABEL, AUDIENCE_LABEL, CHANNEL_LABEL, FLOW_LABEL, fmtMinutes, GROUP_LABEL, JOB_STATUS_LABEL, PURPOSE_LABEL,
  slugLabel, SOURCE_LABEL, STATUS_LABEL, TRIGGER_LABEL, type DurationWords,
} from './shared'
import { delayText, USE_LABEL } from './template-groups'

const camel = (s: string) => s.replace(/[._-]+(\w)/g, (_, c: string) => c.toUpperCase())

/** The words for the value maps in shared.ts and for raw status codes. A value with no word reads as before. */
export function useOutreachText() {
  const tx = useTranslations('controller.console')
  const locale = useLocale()
  return useMemo(() => {
    const f = createFormatters(locale)
    // i18n-keys: controller.console.outreach.*
    const word = (group: string, value: string, fallback: string) => {
      const id = camel(value ?? '')
      return id && tx.has(`outreach.${group}.${id}`) ? tx(`outreach.${group}.${id}`) : fallback
    }
    const label = (group: string, map: Record<string, string>) => (value: string) => word(group, value, map[value] ?? value)
    // Codes shown as they are stored, so their English stays the code.
    const code = (group: string, fallback: (value: string) => string = value => value) => (value: string) => word(group, value, fallback(value))
    const duration: DurationWords = (unit, count) => tx(`outreach.duration.${unit}`, { count: String(count) })
    return {
      /** Like the kit's when(), in the reader's language. */
      when: (value: string | null | undefined) => (value ? f.date(value, { dateStyle: 'medium', timeStyle: 'short' }) : '-'),
      /** A calendar day (YYYY-MM-DD). */
      day: (value: string) => f.date(value) || value,
      status: label('status', STATUS_LABEL),
      channel: label('channel', CHANNEL_LABEL),
      flow: label('flow', FLOW_LABEL),
      audience: label('audience', AUDIENCE_LABEL),
      purpose: label('purpose', PURPOSE_LABEL),
      agentStatus: label('agentStatus', AGENT_STATUS_LABEL),
      trigger: label('trigger', TRIGGER_LABEL),
      toolGroup: label('toolGroup', GROUP_LABEL),
      jobStatus: label('jobStatus', JOB_STATUS_LABEL),
      source: label('source', SOURCE_LABEL),
      templateUse: label('templateUse', USE_LABEL),
      callStatus: code('callStatus'),
      callOutcome: code('callOutcome', slugLabel),
      contactState: code('contactState', slugLabel),
      runState: code('runState', slugLabel),
      taskState: code('taskState'),
      messageState: code('messageState'),
      dndState: code('dndState'),
      effect: code('effect'),
      versionSource: code('versionSource'),
      agentState: code('agentState'),
      // A flag a workflow made up has no word here: its slug, prettified.
      flagName: (name: string) => word('flagName', name, flagWords(name)),
      flagValue: (name: string, value: string) => word(`flagValue.${camel(name)}`, value, flagWords(value)),
      minutes: (m: number) => fmtMinutes(m, duration),
      delay: (m: number) => delayText(m, duration),
    }
  }, [tx, locale])
}

export type OutreachText = ReturnType<typeof useOutreachText>
