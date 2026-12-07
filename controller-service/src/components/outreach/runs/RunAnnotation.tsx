'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton, TextArea, TextInput } from '@/components/admin/kit/form'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { RunAnnotation as Annotation } from '@controller/lib/outreach/workflows/types'
import { WF_API } from '../workflows/types'

const parseTags = (s: string) => [...new Set(s.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))]

/** A note and tags on the run. An annotated run is kept past the retention period and can be found by its tag. */
export default function RunAnnotation({ runId, annotation, onSaved }: { runId: string; annotation: Annotation | null; onSaved?: (a: Annotation | null) => void }) {
  const tr = useTranslations('controller.workflows.runs')
  const canWrite = useCanWrite('ecom_outreach:write')
  const [note, setNote] = useState(annotation?.note ?? '')
  const [tags, setTags] = useState((annotation?.tags ?? []).join(', '))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // A poll brings the stored value back; take it unless the person has typed since.
  const [dirty, setDirty] = useState(false)
  useEffect(() => {
    if (dirty) return
    setNote(annotation?.note ?? '')
    setTags((annotation?.tags ?? []).join(', '))
  }, [annotation, dirty])

  async function save() {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<{ annotation: Annotation | null }>(`${WF_API}/runs/${runId}/annotation`, { method: 'PUT', json: { note, tags: parseTags(tags) } })
    setBusy(false)
    if (!ok) return setError(data.error || tr('annotation.saveFailed'))
    setDirty(false)
    setSaved(true)
    onSaved?.(data.annotation)
  }

  if (!canWrite && !annotation) return null
  return (
    <div className="space-y-2 break-words" data-testid="run-annotation">
      {canWrite ? (
        <>
          <TextArea aria-label={tr('annotation.noteAria')} rows={2} maxLength={500} placeholder={tr('annotation.notePlaceholder')} value={note} onChange={e => { setNote(e.target.value); setDirty(true); setSaved(false) }} />
          <TextInput aria-label={tr('annotation.tagsAria')} placeholder={tr('annotation.tagsPlaceholder')} value={tags} onChange={e => { setTags(e.target.value); setDirty(true); setSaved(false) }} />
          <div className="flex items-center gap-2">
            <FormButton type="button" variant="secondary" pending={busy} pendingLabel={tr('annotation.saving')} disabled={!dirty} onClick={save}>{tr('annotation.save')}</FormButton>
            {saved && <span role="status" className="text-xs text-foreground-muted">{tr('annotation.saved')}</span>}
          </div>
        </>
      ) : (
        <>
          {annotation?.note && <p className="text-sm text-foreground">{annotation.note}</p>}
          {annotation?.tags && <p className="text-xs text-foreground-muted">{annotation.tags.join(', ')}</p>}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
