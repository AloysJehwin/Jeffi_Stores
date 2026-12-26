'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Card, useActionToast } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import type { EnquirySwitches } from '@/lib/enquiries/notify'

/** Who hears of a new enquiry: the bell and the mail, each with its switch. */
export default function NotifyCard({ value, canWrite, onChange }: { value: EnquirySwitches; canWrite: boolean; onChange: (next: EnquirySwitches) => void }) {
  const t = useTranslations('admin.customers')
  const tk = useTranslations('admin.kit')
  const toast = useActionToast()
  const [busy, setBusy] = useState(false)

  const flip = async (key: keyof EnquirySwitches, on: boolean) => {
    setBusy(true)
    onChange({ ...value, [key]: on })
    const r = await api<{ notify?: EnquirySwitches }>('/api/admin/enquiries/sources', { method: 'PATCH', json: { [key]: on } }).catch(() => null)
    if (r?.ok && r.data.notify) onChange(r.data.notify)
    else {
      onChange(value)
      toast.error(r?.data.error || tk('actions.failed'))
    }
    setBusy(false)
  }

  return (
    <Card title={t('enquiries.notify.title')} hint={t('enquiries.notify.hint')}>
      <div className="flex flex-col items-start gap-4">
        <Toggle checked={value.bell} disabled={!canWrite || busy} onChange={on => void flip('bell', on)} label={t('enquiries.notify.bell')} />
        <Toggle checked={value.mail} disabled={!canWrite || busy} onChange={on => void flip('mail', on)} label={t('enquiries.notify.mail')} />
      </div>
    </Card>
  )
}
