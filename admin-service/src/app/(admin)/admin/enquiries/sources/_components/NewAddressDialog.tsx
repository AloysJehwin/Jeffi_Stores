'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, FormButton } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import { OLD_ADDRESS_DAYS } from '@/lib/enquiries/sources'

/** A new address: the old one goes on for some days, or stops at once when somebody else knows it. */
export default function NewAddressDialog({ source, busy, onClose, onMake }: { source: string; busy: boolean; onClose: () => void; onMake: (keepOld: boolean) => Promise<void> }) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const [now, setNow] = useState(false)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('enquiries.setup.newTitle')}
      size="sm"
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy} onClick={() => void onMake(!now)}>
            {t('enquiries.setup.newAddress')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-foreground-secondary">{now ? t('enquiries.setup.newBodyNow', { source }) : t('enquiries.setup.newBody', { source, days: OLD_ADDRESS_DAYS })}</p>
        <Toggle checked={now} onChange={setNow} label={t('enquiries.setup.newNow')} />
      </div>
    </Dialog>
  )
}
