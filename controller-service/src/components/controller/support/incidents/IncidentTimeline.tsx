'use client'

import { useTranslations } from 'next-intl'
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES, type IncidentEvent, type IncidentSeverity, type IncidentStatus } from '@controller/lib/owner-support/incidents/types'
import { agoText, type Translate } from '../text'
import { incidentUrl, mediaLabel, severityText, statusText } from './labels'
import MediaPreview from './MediaPreview'

// i18n-keys: controller.console.support.incidents.timeline.fields.*

const state = (t: Translate, v: string | null) => (v && (INCIDENT_STATUSES as readonly string[]).includes(v) ? statusText(t, v as IncidentStatus) : (v ?? '—'))
const severity = (t: Translate, v: string | null) => (v && (INCIDENT_SEVERITIES as readonly string[]).includes(v) ? severityText(t, v as IncidentSeverity) : (v ?? '—'))

/** What happened, in words: who did what. */
export function eventLine(t: Translate, e: IncidentEvent): string {
  const who = e.actorName ?? t('support.teammate')
  const name = e.body ?? t('support.unknownContact')
  switch (e.kind) {
    case 'opened':
      return t('support.incidents.timeline.opened', { who })
    case 'status':
      return t('support.incidents.timeline.status', { who, from: state(t, e.from), to: state(t, e.to) })
    case 'severity':
      return t('support.incidents.timeline.severity', { who, to: severity(t, e.to) })
    case 'owner':
      return e.to ? t('support.incidents.timeline.owner', { who, name: e.body ?? t('support.teammate') }) : t('support.incidents.timeline.ownerNone', { who })
    case 'edit':
      return t('support.incidents.timeline.edit', { who, field: e.body && t.has(`support.incidents.timeline.fields.${e.body}`) ? t(`support.incidents.timeline.fields.${e.body}`) : (e.body ?? '') })
    case 'report':
      return t('support.incidents.timeline.report', { who, name })
    case 'unreport':
      return t('support.incidents.timeline.unreport', { who, name })
    case 'file':
      return t('support.incidents.timeline.file', { who })
    case 'notify': {
      const [sent = 0, failed = 0, refused = 0] = (e.to ?? '').split('/').map(n => Number(n) || 0)
      return t('support.incidents.timeline.notify', { who, sent, failed, refused })
    }
    case 'owner_note':
      return t(e.file ? 'support.incidents.timeline.ownerFile' : 'support.incidents.timeline.ownerNote', { who })
    default:
      return t('support.incidents.timeline.noted', { who })
  }
}

// Bodies shown under the line: notes, an owner's words, the notice sent, a file's caption.
const SHOWS_BODY = new Set(['note', 'owner_note', 'notify', 'file'])

/** The incident's timeline, oldest first. Notes and files are the team's; an owner's additions (words or files) stand out. */
export default function IncidentTimeline({ incidentId, events }: { incidentId: string; events: IncidentEvent[] }) {
  const t = useTranslations('controller.console')
  if (!events.length) return <p className="px-4 py-3 text-sm text-foreground-muted">{t('support.incidents.timeline.empty')}</p>
  return (
    <ol className="space-y-3 px-4 py-3">
      {events.map(e => (
        <li key={e.id} className={`min-w-0 text-sm ${e.byOwner ? 'rounded-lg border-s-2 border-primary-500 bg-primary-500/5 px-3 py-2' : ''}`}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-foreground-secondary">
            <span className="min-w-0 break-words">{eventLine(t, e)}</span>
            <span className="text-[11px] text-foreground-muted">{agoText(t, e.at)}</span>
          </p>
          {e.body && SHOWS_BODY.has(e.kind) && (
            <p dir="auto" className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-surface-secondary px-3 py-2 text-foreground">
              {e.body}
            </p>
          )}
          {e.file && (
            <div className="mt-1.5">
              <MediaPreview
                url={incidentUrl(incidentId, `/files?event=${e.id}`)}
                name={e.file.name}
                mime={e.file.mime}
                size={e.file.size}
                label={mediaLabel(t, e.file.mime)}
                openLabel={t('support.incidents.media.open', { name: e.file.name })}
              />
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}
