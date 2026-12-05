'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, FormButton } from '@/components/admin/kit'

export type KeepChoice = { database: boolean; media: boolean; config: boolean }

// i18n-keys: controller.console.tenantDetail.deprovision.*
const ITEMS: { key: keyof KeepChoice; label: string; what: string }[] = [
  { key: 'database', label: 'database', what: 'databaseWhat' },
  { key: 'media', label: 'media', what: 'mediaWhat' },
  { key: 'config', label: 'config', what: 'configWhat' },
]

/**
 * Deprovision asks the administrator what to keep for the store's owner. Nothing is chosen for
 * them: each item needs "Keep" or "Delete" before the button works.
 */
export default function DeprovisionDialog({
  open,
  slug,
  retentionDays,
  building = false,
  onClose,
  onConfirm,
}: {
  open: boolean
  slug: string
  retentionDays: number
  /** Its build is still going: it is stopped first. */
  building?: boolean
  onClose: () => void
  onConfirm: (keep: KeepChoice) => Promise<void>
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [choice, setChoice] = useState<Partial<KeepChoice>>({})
  const [pending, setPending] = useState(false)
  const ready = ITEMS.every(i => typeof choice[i.key] === 'boolean')
  const keepsAny = ITEMS.some(i => choice[i.key] === true)

  const close = () => {
    if (pending) return
    setChoice({})
    onClose()
  }
  const submit = async () => {
    if (!ready) return
    setPending(true)
    try {
      await onConfirm(choice as KeepChoice)
      setChoice({})
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={building ? t('tenantDetail.deprovision.titleBuilding', { slug }) : t('tenantDetail.deprovision.title', { slug })}
      description={building ? t('tenantDetail.deprovision.descriptionBuilding') : t('tenantDetail.deprovision.description')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={close} disabled={pending}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton
            type="button"
            onClick={submit}
            disabled={!ready}
            pending={pending}
            pendingLabel={building ? t('tenantDetail.deprovision.stopping') : t('tenantDetail.deprovision.deprovisioning')}
            className="!bg-red-600 hover:!bg-red-700"
          >
            {building ? t('tenantDetail.deprovision.stopAndDeprovision') : t('tenantDetail.deprovision.confirm')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4 min-w-0">
        <p className="text-sm text-foreground-secondary">{t('tenantDetail.deprovision.intro')}</p>
        {ITEMS.map(item => (
          <fieldset key={item.key} className="rounded-lg border border-border-default p-3 min-w-0">
            <legend className="px-1 text-sm font-semibold text-foreground">{t(`tenantDetail.deprovision.${item.label}`)}</legend>
            <p className="text-xs text-foreground-secondary">{t(`tenantDetail.deprovision.${item.what}`)}</p>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
              {[
                { value: true, text: t('tenantDetail.deprovision.keep') },
                { value: false, text: t('tenantDetail.deprovision.deleteNow') },
              ].map(o => (
                <label key={String(o.value)} className="inline-flex items-center gap-2 cursor-pointer text-sm text-foreground">
                  <input
                    type="radio"
                    name={`keep-${item.key}`}
                    checked={choice[item.key] === o.value}
                    onChange={() => setChoice(c => ({ ...c, [item.key]: o.value }))}
                    disabled={pending}
                    className="w-4 h-4 accent-accent-600"
                  />
                  {o.text}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <p className="text-xs text-foreground-secondary">
          {keepsAny
            ? t('tenantDetail.deprovision.keptFor', { days: retentionDays })
            : ready
              ? t('tenantDetail.deprovision.nothingKept')
              : t('tenantDetail.deprovision.pickEach')}
        </p>
      </div>
    </Dialog>
  )
}
