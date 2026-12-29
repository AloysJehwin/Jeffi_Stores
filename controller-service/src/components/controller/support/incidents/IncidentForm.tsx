'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { TEAM_WA_BASE } from '@controller/lib/team-whatsapp/types'
import {
  INCIDENT_AREAS,
  INCIDENT_SEVERITIES,
  INCIDENTS_BASE,
  MAX_DETAIL,
  MAX_TITLE,
  type Incident,
  type IncidentArea,
  type IncidentDetailResponse,
  type IncidentSeverity,
} from '@controller/lib/owner-support/incidents/types'
import { responseError } from '../text'
import { areaText, incidentUrl, severityText } from './labels'

export interface IncidentDraft {
  title?: string
  area?: IncidentArea
  detail?: string | null
  severity?: IncidentSeverity
  ownerId?: string | null
  /** Conversations whose reports a new incident starts with (media: false leaves out the files they sent). */
  reports?: { conversationId: string; excerpt?: string; media?: boolean }[]
}

type Member = { id: string; name: string }

/** Opens a new incident (with the given reports) or edits one: title, what is affected, how bad, who works on it. */
export default function IncidentForm({
  open,
  incident,
  draft,
  onClose,
  onSaved,
}: {
  open: boolean
  /** Editing this one; without it a new incident is opened. */
  incident?: Incident | null
  draft?: IncidentDraft | null
  onClose: () => void
  onSaved: (detail: IncidentDetailResponse) => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [title, setTitle] = useState('')
  const [area, setArea] = useState<IncidentArea>('other')
  const [detail, setDetail] = useState('')
  const [severity, setSeverity] = useState<IncidentSeverity>('minor')
  const [ownerId, setOwnerId] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Seeded when it opens only: a parent's re-render must not wipe what is being typed.
  const seed = useRef({ incident, draft })
  seed.current = { incident, draft }
  useEffect(() => {
    if (!open) return
    const { incident, draft } = seed.current
    setTitle(incident?.title ?? draft?.title ?? '')
    setArea(incident?.area ?? draft?.area ?? 'other')
    setDetail(incident?.detail ?? draft?.detail ?? '')
    setSeverity(incident?.severity ?? draft?.severity ?? 'minor')
    setOwnerId(incident?.ownerId ?? draft?.ownerId ?? '')
    setError(null)
    void fetch(`${TEAM_WA_BASE}/members`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: { members?: Member[] } | null) => setMembers(d?.members ?? []))
      .catch(() => setMembers([]))
  }, [open])

  const save = async () => {
    setSaving(true)
    setError(null)
    const body = { title: title.trim(), area, detail: detail.trim() || null, severity, ownerId: ownerId || null }
    const r = await fetch(incident ? incidentUrl(incident.id) : INCIDENTS_BASE, {
      method: incident ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(incident ? body : { ...body, detail: body.detail ?? undefined, reports: draft?.reports ?? [] }),
    }).catch(() => null)
    setSaving(false)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.incidents.saveError'))
      return
    }
    onSaved((await r.json()) as IncidentDetailResponse)
  }

  const reports = draft?.reports?.length ?? 0
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={incident ? t('support.incidents.form.editTitle', { number: incident.number }) : t('support.incidents.new')}
      description={!incident && reports ? t('support.incidents.form.withReports', { count: reports }) : undefined}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" pending={saving} pendingLabel={tc('status.saving')} disabled={!title.trim()} onClick={save}>
            {incident ? tc('actions.save') : t('support.incidents.form.create')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label={t('support.incidents.form.title')} htmlFor="incident-title" hint={t('support.incidents.form.titleHint')}>
          <TextInput id="incident-title" dir="auto" value={title} maxLength={MAX_TITLE} placeholder={t('support.incidents.form.titleExample')} onChange={e => setTitle(e.target.value)} />
        </FormField>
        <FormField label={t('support.incidents.form.severity')}>
          <SegmentedControl
            ariaLabel={t('support.incidents.form.severity')}
            value={severity}
            onChange={v => setSeverity(v as IncidentSeverity)}
            options={INCIDENT_SEVERITIES.map(s => ({ value: s, label: severityText(t, s) }))}
          />
        </FormField>
        <AdminSelect
          id="incident-area"
          label={t('support.incidents.form.area')}
          value={area}
          onChange={v => setArea(v as IncidentArea)}
          options={INCIDENT_AREAS.map(a => ({ value: a, label: areaText(t, a) }))}
        />
        <FormField label={t('support.incidents.form.detail')} htmlFor="incident-detail">
          <TextArea id="incident-detail" dir="auto" rows={3} value={detail} maxLength={MAX_DETAIL} onChange={e => setDetail(e.target.value)} />
        </FormField>
        <AdminSelect
          id="incident-owner"
          label={t('support.incidents.form.owner')}
          value={ownerId}
          onChange={setOwnerId}
          options={[{ value: '', label: t('support.unassigned') }, ...members.map(m => ({ value: m.id, label: m.name }))]}
        />
        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
