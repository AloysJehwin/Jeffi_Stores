'use client'

import { useState } from 'react'
import { Card, FormButton, FormField, NumberInput, api } from '@/components/admin/kit'
import { useToast } from '@/contexts/ToastContext'
import { ANSWERED_DAYS, PAUSE } from '@controller/lib/ecom-campaigns/types'
import { API, useLoad, useT } from './shared'

/** The days between two automatic messages to one person: one setting for campaigns, scenarios and setup reminders. Outreach's messages count, but don't wait. */
export default function PauseSetting({ canWrite, onSaved }: { canWrite: boolean; onSaved: () => void }) {
  const t = useT()
  const { showToast } = useToast()
  const { data, reload } = useLoad<{ days: number }>(`${API}/pause`)
  const [typed, setTyped] = useState<number | '' | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const days = typed ?? data.days
  const valid = days !== '' && days >= PAUSE.min && days <= PAUSE.max

  async function save() {
    setBusy(true)
    const r = await api(`${API}/pause`, { method: 'POST', json: { days } })
    setBusy(false)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t('campaigns.scenarios.done.saved'), 'success')
    setTyped(null)
    reload()
    onSaved()
  }

  return (
    <Card title={t('campaigns.pause.title')} hint={t('campaigns.pause.hint', { answered: ANSWERED_DAYS })}>
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={t('campaigns.pause.days')} htmlFor="message-pause" hint={t('campaigns.pause.range', { min: PAUSE.min, max: PAUSE.max })}>
          <NumberInput id="message-pause" min={PAUSE.min} max={PAUSE.max} value={days} disabled={!canWrite} onChange={e => setTyped(e.target.value === '' ? '' : Math.round(Number(e.target.value)))} />
        </FormField>
        {canWrite && days !== data.days && <FormButton type="button" pending={busy} disabled={!valid} onClick={save}>{t('campaigns.pause.save')}</FormButton>}
      </div>
    </Card>
  )
}
