import type { Tone } from '@/components/admin/kit/tones'
import { INCIDENTS_BASE, mediaKind, type IncidentArea, type IncidentSeverity, type IncidentStatus } from '@controller/lib/owner-support/incidents/types'
import type { Translate } from '../text'

// The incident screens' words and tones for stored values.

// i18n-keys: controller.console.support.incidents.status.*
// i18n-keys: controller.console.support.incidents.severity.*
// i18n-keys: controller.console.support.incidents.area.*
// i18n-keys: controller.console.support.incidents.media.kind.*

export const STATUS_TONE: Record<IncidentStatus, Tone> = { new: 'blue', investigating: 'amber', fixing: 'amber', fixed: 'green', closed: 'muted' }
export const SEVERITY_TONE: Record<IncidentSeverity, Tone> = { critical: 'red', major: 'amber', minor: 'muted' }

export const statusText = (t: Translate, s: IncidentStatus) => t(`support.incidents.status.${s}`)
export const severityText = (t: Translate, s: IncidentSeverity) => t(`support.incidents.severity.${s}`)
export const areaText = (t: Translate, a: IncidentArea) => t(`support.incidents.area.${a}`)
/** What a file is, for one that has no name: "Picture", "Voice note". */
export const mediaLabel = (t: Translate, mime: string | null) => t(`support.incidents.media.kind.${mediaKind(mime) ?? 'document'}`)

/** A span of minutes in its largest two units: "45 min", "3 h 20 min", "2 d 4 h"; a dash when there is none yet. */
export function minutesText(t: Translate, minutes: number | null): string {
  if (minutes == null) return '—'
  if (minutes < 60) return t('support.incidents.span.minutes', { m: minutes })
  const h = Math.floor(minutes / 60)
  if (h < 24) return t('support.incidents.span.hours', { h, m: minutes % 60 })
  return t('support.incidents.span.days', { d: Math.floor(h / 24), h: h % 24 })
}

export const incidentUrl = (id: string, rest = '') => `${INCIDENTS_BASE}/${id}${rest}`
