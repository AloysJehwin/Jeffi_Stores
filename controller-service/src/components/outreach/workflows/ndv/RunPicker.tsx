'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { api } from '@/components/admin/kit/core'
import AdminSelect from '@/components/admin/AdminSelect'
import { WF_API } from '../types'
import { enumText } from './enum-text'

interface RunItem {
  id: string
  status: string
  source: string
  startedAt: string
  test?: boolean
}

const when = (iso: string, f: Formatters) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : f.date(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Which run the data panel and the live previews read: the latest test run by default, or any of the last 20. */
export default function RunPicker({ workflowId, runId, onChange }: { workflowId: string; runId: string | null; onChange: (runId: string | null) => void }) {
  const t = useTranslations('controller.workflows')
  const f = createFormatters(useLocale())
  const [runs, setRuns] = useState<RunItem[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    void api<{ runs: RunItem[] }>(`${WF_API}/${workflowId}/sample?list=1`).then(({ ok, data }) => {
      if (!live) return
      setFailed(!ok)
      if (ok) setRuns(data.runs ?? [])
    })
    return () => {
      live = false
    }
  }, [workflowId])
  return (
    <div className="space-y-1">
      <AdminSelect
        ariaLabel={t('ndv.run')}
        label={t('ndv.dataFrom')}
        className="w-full"
        value={runId ?? ''}
        onChange={v => onChange(v || null)}
        options={[{ value: '', label: t('ndv.latestTestRun') }, ...runs.map(r => ({ value: r.id, label: `${when(r.startedAt, f)} · ${enumText(t, 'ndv.runStatus', r.status)} · ${enumText(t, 'ndv.runSource', r.test ? 'test' : r.source)}` }))]}
      />
      {failed && <p role="alert" className="text-[11px] text-foreground-muted">{t('ndv.runsNotAvailable')}</p>}
    </div>
  )
}
