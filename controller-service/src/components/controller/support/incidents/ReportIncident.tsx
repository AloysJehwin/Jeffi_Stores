'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Siren } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import { guessArea } from '@controller/lib/owner-support/incidents/similar'
import { INCIDENTS_BASE, MAX_EXCERPT, teamMediaUrl, type Incident, type SuggestionsResponse } from '@controller/lib/owner-support/incidents/types'
import { responseError } from '../text'
import IncidentForm from './IncidentForm'
import { incidentUrl, mediaLabel, STATUS_TONE, statusText } from './labels'
import MediaPreview from './MediaPreview'


/** From a conversation: add what the person wrote and sent to an open incident (closest first), or open a new one with it. */
export default function ReportIncident({ person, onOpen }: { person: PersonDetail; onOpen: (incidentId: string) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('support:write')
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<SuggestionsResponse | null>(null)
  const [excerpt, setExcerpt] = useState('')
  const [withMedia, setWithMedia] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ id: string; number: number; added: boolean } | null>(null)
  if (!canWrite) return null

  const start = async () => {
    setOpen(true)
    setData(null)
    setDone(null)
    setError(null)
    setWithMedia(true)
    const r = await fetch(`${INCIDENTS_BASE}/suggestions?c=${encodeURIComponent(person.id)}`).catch(() => null)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.loadError'))
      setData({ suggestions: [], matches: [], said: null, media: [] })
      return
    }
    const d = (await r.json()) as SuggestionsResponse
    setData(d)
    setExcerpt(d.said?.text ?? '')
  }

  const addTo = async (incident: Incident) => {
    setBusy(incident.id)
    setError(null)
    const r = await fetch(incidentUrl(incident.id, '/reports'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: person.id, excerpt: excerpt.trim() || undefined, media: withMedia }),
    }).catch(() => null)
    setBusy(null)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.saveError'))
      return
    }
    const d = (await r.json()) as { added: boolean }
    setDone({ id: incident.id, number: incident.number, added: d.added })
  }

  const close = () => setOpen(false)
  const name = person.name ?? t('support.unknownContact')
  return (
    <>
      <button
        type="button"
        onClick={() => void start()}
        className="h-control inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
      >
        <Siren className="h-3.5 w-3.5" aria-hidden /> {t('support.incidents.report.button')}
      </button>
      <Dialog
        open={open && !creating}
        onClose={close}
        title={t('support.incidents.report.button')}
        footer={
          done ? (
            <>
              <FormButton type="button" variant="secondary" onClick={close}>
                {tc('actions.close')}
              </FormButton>
              <FormButton type="button" onClick={() => (close(), onOpen(done.id))}>
                {t('support.incidents.report.openIncident', { number: done.number })}
              </FormButton>
            </>
          ) : (
            <>
              <FormButton type="button" variant="secondary" onClick={close}>
                {tc('actions.cancel')}
              </FormButton>
              <FormButton type="button" variant="secondary" disabled={!data} onClick={() => setCreating(true)}>
                {t('support.incidents.new')}
              </FormButton>
            </>
          )
        }
      >
        {done ? (
          <p role="status" className="text-sm text-foreground">
            {done.added ? t('support.incidents.report.added', { number: done.number }) : t('support.incidents.report.already', { number: done.number })}
          </p>
        ) : (
          <div className="space-y-3">
            <FormField label={t('support.incidents.report.whatTheyWrote', { name })} htmlFor="incident-excerpt" hint={t('support.incidents.report.excerptHint')}>
              <TextArea id="incident-excerpt" dir="auto" rows={3} value={excerpt} maxLength={MAX_EXCERPT} onChange={e => setExcerpt(e.target.value)} />
            </FormField>
            {!!data?.media.length && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('support.incidents.media.title')}</p>
                <ul className="flex flex-wrap items-start gap-2">
                  {data.media.map((m, n) => (
                    <li key={`${m.messageId ?? 'kept'}-${n}`} className="min-w-0 max-w-full">
                      <MediaPreview
                        url={teamMediaUrl(m)}
                        name={m.name}
                        mime={m.mime}
                        size={m.size}
                        label={mediaLabel(t, m.mime)}
                        openLabel={t('support.incidents.media.open', { name: m.name ?? mediaLabel(t, m.mime) })}
                        missing={t('support.incidents.media.notKept')}
                      />
                    </li>
                  ))}
                </ul>
                <div className="mt-2">
                  <Toggle checked={withMedia} onChange={setWithMedia} size="sm" label={t('support.incidents.media.include', { count: data.media.length })} />
                </div>
              </div>
            )}
            <div>
              <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('support.incidents.report.openOnes')}</p>
              {!data ? (
                <p className="text-sm text-foreground-muted">{t('support.loading')}</p>
              ) : data.matches.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('support.incidents.report.noneOpen')}</p>
              ) : (
                <ul className="divide-y divide-border-default rounded-lg border border-border-default">
                  {data.matches.map(i => (
                    <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="truncate text-sm font-medium text-foreground" dir="auto">
                          #{i.number} {i.title}
                        </p>
                        <p className="text-xs text-foreground-muted">{t('support.incidents.list.reports', { count: i.reports })}</p>
                      </div>
                      <Badge tone={STATUS_TONE[i.status]}>{statusText(t, i.status)}</Badge>
                      <FormButton type="button" variant="secondary" pending={busy === i.id} disabled={!!busy} onClick={() => void addTo(i)}>
                        {t('support.incidents.report.addHere')}
                      </FormButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {error && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>
        )}
      </Dialog>
      <IncidentForm
        open={creating}
        // The title is the team's own words, never what a reporter wrote: everyone on the incident reads it.
        draft={{ area: guessArea(excerpt) ?? undefined, reports: [{ conversationId: person.id, excerpt: excerpt.trim() || undefined, media: withMedia }] }}
        onClose={() => setCreating(false)}
        onSaved={d => {
          setCreating(false)
          setDone({ id: d.incident.id, number: d.incident.number, added: true })
        }}
      />
    </>
  )
}
