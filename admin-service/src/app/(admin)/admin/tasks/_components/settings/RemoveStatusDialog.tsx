'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog, FormButton, FormField } from '@/components/admin/kit'

// Removing a saved status: its issues need a new home. Counts are not known here, so it always asks.

export default function RemoveStatusDialog({
  name,
  options,
  initial,
  onClose,
  onConfirm,
}: {
  /** Null while closed. */
  name: string | null
  options: { value: string; label: string }[]
  initial: string | null
  onClose: () => void
  onConfirm: (target: string) => void
}) {
  const t = useTranslations('admin.tasks')
  const id = useId()
  const [target, setTarget] = useState(initial ?? '')
  useEffect(() => setTarget(initial ?? ''), [initial, name])
  return (
    <Dialog
      open={name !== null}
      onClose={onClose}
      title={t('settings.workflow.removeDialog.title', { name: name ?? '' })}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('settings.cancel')}
          </FormButton>
          <FormButton type="button" disabled={!target} onClick={() => onConfirm(target)}>
            {t('settings.workflow.removeDialog.confirm')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-foreground-secondary">{t('settings.workflow.removeDialog.body')}</p>
        <FormField label={t('settings.workflow.removeDialog.moveTo')} htmlFor={id}>
          <AdminSelect id={id} ariaLabel={t('settings.workflow.removeDialog.moveTo')} value={target} onChange={setTarget} options={options} />
        </FormField>
      </div>
    </Dialog>
  )
}
