'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, MessagesSquare, Paperclip, Pencil, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge } from '@/components/admin/kit/core'
import { FileButton, FormButton, TextArea } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { ErrorState } from '@/components/admin/kit/states'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { TEAM_WA_BASE } from '@controller/lib/team-whatsapp/types'
import {
  FILE_ACCEPT,
  MEDIA_MAX_BYTES,
  mediaKind,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  MAX_NOTE,
  type IncidentDetailResponse,
  type IncidentPatchKey,
  type IncidentReport,
  teamMediaUrl,
} from '@controller/lib/owner-support/incidents/types'
import { agoText, channelText, refusalText, responseError, type Translate } from '../text'
import IncidentForm from './IncidentForm'
import IncidentTimeline from './IncidentTimeline'
import { areaText, incidentUrl, mediaLabel, minutesText, SEVERITY_TONE, severityText, STATUS_TONE, statusText } from './labels'
import MediaPreview from './MediaPreview'
import NotifyDialog from './NotifyDialog'

type Member = { id: string; name: string }

const sinceFirst = (from: string, to: string | null) => (to ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000)) : null)

function notifyBadge(t: Translate, r: IncidentReport) {
  if (!r.notify) return null
  if (r.notify.state === 'sent') return <Badge tone="green">{t('support.incidents.reports.told')}</Badge>
  if (r.notify.state === 'sending') return <Badge tone="blue">{t('support.incidents.reports.sending')}</Badge>
  if (r.notify.state === 'failed') return <Badge tone="red">{t('support.incidents.reports.failed')}</Badge>
  const why = r.notify.error === 'no_channel' || r.notify.error === 'not_found' ? t('support.incidents.notify.unreachable') : refusalText(t, r.notify.error)
  return <Badge tone="amber">{why}</Badge>
}

/** One incident: its state and owner, the reports it gathers, the timeline, and telling reporters once it is fixed. */
export default function IncidentDetail({ id, onBack, onOpenConversation, onChanged }: { id: string; onBack: () => void; onOpenConversation: (conversationId: string) => void; onChanged?: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('support:write')
  const [d, setD] = useState<IncidentDetailResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [editing, setEditing] = useState(false)
  const [notifying, setNotifying] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'note' | 'file' | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(incidentUrl(id)).catch(() => null)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.loadError'))
      return
    }
    setError(null)
    setD((await r.json()) as IncidentDetailResponse)
  }, [id, t])
  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load())
  useEffect(() => {
    void fetch(`${TEAM_WA_BASE}/members`)
      .then(r => (r.ok ? r.json() : null))
      .then((x: { members?: Member[] } | null) => setMembers(x?.members ?? []))
      .catch(() => null)
  }, [])

  const apply = async (r: Response | null, fallback: string) => {
    if (!r?.ok) {
      setActionError(r ? await responseError(t, r) : t(fallback))
      return false
    }
    setActionError(null)
    const next = (await r.json()) as IncidentDetailResponse
    if (next?.incident) setD(next)
    onChanged?.()
    return true
  }

  const patch = async (body: Partial<Record<IncidentPatchKey, string | null>>) =>
    apply(await fetch(incidentUrl(id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), 'support.incidents.saveError')

  const addNote = async () => {
    setBusy('note')
    const ok = await apply(
      await fetch(incidentUrl(id, '/events'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: note.trim() }) }).catch(() => null),
      'support.incidents.saveError'
    )
    setBusy(null)
    if (ok) setNote('')
  }

  const upload = async (file: File | undefined) => {
    if (!file) return
    // Refused here before a long upload; the route checks the same.
    const kind = mediaKind(file.type)
    if (!kind || file.size > MEDIA_MAX_BYTES[kind]) return setActionError(t(kind ? 'support.incidents.media.tooLarge' : 'support.incidents.media.unsupported', { name: file.name }))
    setBusy('file')
    const form = new FormData()
    form.append('file', file)
    await apply(await fetch(incidentUrl(id, '/files'), { method: 'POST', body: form }).catch(() => null), 'support.incidents.uploadError')
    setBusy(null)
  }

  const removeReport = async (reportId: string) => {
    setRemoving(null)
    await apply(await fetch(incidentUrl(id, `/reports?report=${encodeURIComponent(reportId)}`), { method: 'DELETE' }).catch(() => null), 'support.incidents.saveError')
  }

  if (error && !d) return <ErrorState title={t('support.incidents.loadError')} body={error} actionNode={<FormButton type="button" variant="secondary" onClick={() => void load()}>{tc('actions.retry')}</FormButton>} bare />
  if (!d) return <p className="p-4 text-sm text-foreground-muted">{t('support.loading')}</p>

  const i = d.incident
  const answer = sinceFirst(i.firstReportedAt, i.answeredAt)
  const fix = sinceFirst(i.firstReportedAt, i.fixedAt)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border-default bg-surface-elevated px-3">
        <button type="button" onClick={onBack} aria-label={t('support.incidents.title')} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm text-foreground-secondary hover:bg-surface-secondary max-md:h-control">
          <ArrowLeft className="h-4 w-4" aria-hidden /> <span className="max-md:hidden">{t('support.incidents.title')}</span>
        </button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground" dir="auto">
          #{i.number} {i.title}
        </h2>
        {canWrite && <IconButton icon={Pencil} label={t('support.incidents.edit')} variant="accent" onClick={() => setEditing(true)} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 max-md:p-3">
        <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {/* A phone shows state and severity once, in the controls above. */}
              <span className="contents max-md:hidden">
                <Badge tone={STATUS_TONE[i.status]}>{statusText(t, i.status)}</Badge>
                <Badge tone={SEVERITY_TONE[i.severity]}>{severityText(t, i.severity)}</Badge>
              </span>
              <Badge>{areaText(t, i.area)}</Badge>
              {i.detail && <p className="basis-full whitespace-pre-wrap break-words text-sm text-foreground-secondary" dir="auto">{i.detail}</p>}
            </div>
            {/* Closed after its fix, it stays while somebody still waits for the notice. */}
            {(i.status === 'fixed' || (i.status === 'closed' && !!i.fixedAt && i.untold > 0)) && canWrite && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3">
                <p className="min-w-0 flex-1 basis-56 text-sm text-foreground">{i.untold ? t('support.incidents.notify.pending', { count: i.untold }) : t('support.incidents.notify.allTold')}</p>
                <FormButton type="button" variant={i.untold ? 'primary' : 'secondary'} onClick={() => setNotifying(true)}>
                  {t('support.incidents.notify.open')}
                </FormButton>
              </div>
            )}
            {actionError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {actionError}
              </p>
            )}
            <section aria-labelledby="incident-reports" className="rounded-xl border border-border-default bg-surface-elevated">
              <h3 id="incident-reports" className="border-b border-border-default px-4 py-2.5 text-sm font-semibold text-foreground">
                {t('support.incidents.reports.title', { count: d.reports.length })}
              </h3>
              {d.reports.length === 0 ? (
                <p className="px-4 py-3 text-sm text-foreground-muted">{t('support.incidents.reports.empty')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {d.reports.map(r => (
                    <li key={r.id} className="flex flex-wrap items-start gap-2 px-4 py-2.5">
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="truncate text-sm font-medium text-foreground">
                          {r.name ?? t('support.unknownContact')}
                          {r.store && <span className="font-normal text-foreground-muted"> · {r.store}</span>}
                        </p>
                        {r.excerpt && <p dir="auto" className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-xs text-foreground-secondary">{r.excerpt}</p>}
                        {r.media.length > 0 && (
                          <ul aria-label={t('support.incidents.media.title')} className="mt-1.5 flex flex-wrap items-start gap-2">
                            {r.media.map((m, n) => (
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
                        )}
                        <p className="mt-0.5 text-[11px] text-foreground-muted">
                          {channelText(t, r.channel)} · {agoText(t, r.reportedAt)}
                        </p>
                      </div>
                      <div className="ms-auto flex flex-wrap items-center justify-end gap-1">
                        {notifyBadge(t, r)}
                        <IconButton icon={MessagesSquare} label={t('support.incidents.reports.openConversation', { name: r.name ?? t('support.unknownContact') })} size="sm" onClick={() => onOpenConversation(r.conversationId)} />
                        {canWrite &&
                          (removing === r.id ? (
                            <span className="flex items-center gap-2 text-xs">
                              <button type="button" onClick={() => void removeReport(r.id)} className="font-medium text-red-600 hover:underline dark:text-red-400">
                                {tc('actions.remove')}
                              </button>
                              <button type="button" onClick={() => setRemoving(null)} className="text-foreground-muted hover:text-foreground">
                                {tc('actions.cancel')}
                              </button>
                            </span>
                          ) : (
                            <IconButton icon={X} label={t('support.incidents.reports.remove', { name: r.name ?? t('support.unknownContact') })} size="sm" variant="danger" onClick={() => setRemoving(r.id)} />
                          ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="incident-timeline" className="rounded-xl border border-border-default bg-surface-elevated">
              <h3 id="incident-timeline" className="border-b border-border-default px-4 py-2.5 text-sm font-semibold text-foreground">
                {t('support.incidents.timeline.title')}
              </h3>
              <IncidentTimeline incidentId={i.id} events={d.events} />
              {canWrite && (
                <div className="space-y-2 border-t border-border-default p-3">
                  <TextArea aria-label={t('support.incidents.timeline.note')} placeholder={t('support.incidents.timeline.notePlaceholder')} dir="auto" rows={2} value={note} maxLength={MAX_NOTE} onChange={e => setNote(e.target.value)} />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <span className="me-auto inline-flex items-center gap-1 text-xs text-foreground-muted">
                      <Paperclip className="h-3.5 w-3.5" aria-hidden />
                      <FileButton aria-label={t('support.incidents.timeline.attach')} label={busy === 'file' ? t('support.incidents.timeline.uploading') : t('support.incidents.timeline.attach')} accept={FILE_ACCEPT} disabled={!!busy} onFile={f => void upload(f)} />
                    </span>
                    <FormButton type="button" pending={busy === 'note'} disabled={!note.trim() || !!busy} onClick={() => void addNote()}>
                      {t('support.incidents.timeline.addNote')}
                    </FormButton>
                  </div>
                  <p className="text-[11px] text-foreground-muted">{t('support.incidents.timeline.attachHint')}</p>
                </div>
              )}
            </section>
          </div>
          {/* On a phone state, severity and owner come first, before the reports and the timeline. */}
          <aside className="min-w-0 space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 lg:self-start max-md:order-first">
            <AdminSelect
              id="incident-state"
              label={t('support.incidents.form.state')}
              value={i.status}
              disabled={!canWrite}
              onChange={v => void patch({ status: v })}
              options={INCIDENT_STATUSES.map(s => ({ value: s, label: statusText(t, s) }))}
            />
            <div>
              <p className="mb-1 text-sm font-medium text-foreground">{t('support.incidents.form.severity')}</p>
              <SegmentedControl
                ariaLabel={t('support.incidents.form.severity')}
                value={i.severity}
                disabled={!canWrite}
                onChange={v => void patch({ severity: v })}
                options={INCIDENT_SEVERITIES.map(s => ({ value: s, label: severityText(t, s) }))}
              />
            </div>
            <AdminSelect
              id="incident-owner-quick"
              label={t('support.incidents.form.owner')}
              value={i.ownerId ?? ''}
              disabled={!canWrite}
              onChange={v => void patch({ ownerId: v || null })}
              options={[{ value: '', label: t('support.unassigned') }, ...(i.ownerId && !members.some(m => m.id === i.ownerId) ? [{ value: i.ownerId, label: i.ownerName ?? t('support.teammate') }] : []), ...members.map(m => ({ value: m.id, label: m.name }))]}
            />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-t border-border-default pt-3 text-xs">
              <dt className="text-foreground-muted">{t('support.incidents.facts.firstReport')}</dt>
              <dd className="text-end text-foreground">{agoText(t, i.firstReportedAt)}</dd>
              <dt className="text-foreground-muted">{t('support.incidents.cards.toAnswer')}</dt>
              <dd className="text-end text-foreground">{minutesText(t, answer)}</dd>
              <dt className="text-foreground-muted">{t('support.incidents.cards.toFix')}</dt>
              <dd className="text-end text-foreground">{minutesText(t, fix)}</dd>
              <dt className="text-foreground-muted">{t('support.incidents.facts.told')}</dt>
              <dd className="text-end text-foreground">{i.notifiedAt ? agoText(t, i.notifiedAt) : '—'}</dd>
            </dl>
          </aside>
        </div>
      </div>
      <IncidentForm open={editing} incident={i} onClose={() => setEditing(false)} onSaved={next => (setEditing(false), setD(next), onChanged?.())} />
      <NotifyDialog incident={i} open={notifying} onClose={() => setNotifying(false)} onSent={r => (setNotifying(false), r.detail && setD(r.detail), onChanged?.())} />
    </div>
  )
}
