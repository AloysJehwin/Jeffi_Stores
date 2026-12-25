'use client'

import { useState } from 'react'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { useWidgetText } from '@/components/admin/widgets/stores'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { TEMPLATES } from '@/lib/dashboards/templates'
import type { DashboardDoc } from '@/lib/dashboards/types'

// Create a dashboard (blank or from a template) and rename one.

const BASE = '/api/admin/analytics/dashboards'

export function NewDashboardDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (doc: DashboardDoc) => void }) {
  const { t } = useWidgetText()
  const india = useStoreIsIndia()
  // Abroad two templates leave out the courier returns and the GST that their text names.
  const about = (key: string) => (!india && t.has(`templates.${key}.abroad`) ? t(`templates.${key}.abroad`) : t(`templates.${key}.description`))
  const [name, setName] = useState('')
  const [template, setTemplate] = useState('sales')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<{ dashboard: DashboardDoc }>(BASE, { method: 'POST', json: { name: name.trim() || t(`templates.${template}.name`), template } })
    setBusy(false)
    if (ok) onCreated(data.dashboard)
    else setError(data.error ?? t('api.saveFailed'))
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('newDashboard')}
      footer={
        <div className="flex w-full justify-end">
          <FormButton type="button" pending={busy} onClick={create}>
            {t('create')}
          </FormButton>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label={t('name')} htmlFor="dash-name">
          <TextInput id="dash-name" value={name} maxLength={80} placeholder={t(`templates.${template}.name`)} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label={t('startFrom')}>
          <div role="radiogroup" aria-label={t('startFrom')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TEMPLATES.map((tpl) => {
              const on = tpl.key === template
              return (
                <button
                  key={tpl.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTemplate(tpl.key)}
                  className={`rounded-lg border p-3 text-start transition-colors ${on ? 'border-accent-500 bg-surface-secondary' : 'border-border-default hover:bg-surface-secondary'}`}
                >
                  <p className="text-sm font-medium text-foreground">{t(`templates.${tpl.key}.name`)}</p>
                  <p className="mt-0.5 text-xs text-foreground-muted">{about(tpl.key)}</p>
                </button>
              )
            })}
          </div>
        </FormField>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}

export function RenameDialog({ doc, onClose, onSaved }: { doc: DashboardDoc; onClose: () => void; onSaved: (doc: DashboardDoc) => void }) {
  const { t } = useWidgetText()
  const [name, setName] = useState(doc.name)
  const [description, setDescription] = useState(doc.description)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<{ dashboard: DashboardDoc }>(`${BASE}/${doc.id}`, { method: 'PATCH', json: { name: name.trim(), description: description.trim() } })
    setBusy(false)
    if (ok) onSaved(data.dashboard)
    else setError(data.error ?? t('api.saveFailed'))
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rename')}
      footer={
        <div className="flex w-full justify-end">
          <FormButton type="button" pending={busy} disabled={!name.trim()} onClick={save}>
            {t('save')}
          </FormButton>
        </div>
      }
    >
      <div className="space-y-4">
        <FormField label={t('name')} htmlFor="dash-rename">
          <TextInput id="dash-rename" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label={t('dashDescription')} htmlFor="dash-desc">
          <TextArea id="dash-desc" value={description} maxLength={280} onChange={(e) => setDescription(e.target.value)} />
        </FormField>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}
