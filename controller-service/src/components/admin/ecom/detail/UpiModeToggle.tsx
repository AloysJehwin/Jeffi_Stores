'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Power } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

type Mode = 'auto' | 'off'

/**
 * The platform's on/off switch for a store's UPI (tenants.upi_mode auto|off). While on, the store's
 * provider picks itself: PhonePe when it has saved credentials, otherwise its own UPI ID.
 */
export default function UpiModeToggle({ tenantId, initial, hasPhonePe, upiId }: { tenantId: string; initial?: string | null; hasPhonePe: boolean; upiId: string | null }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  // Rows from before v2 (platform / own / manual) all mean "on".
  const [mode, setMode] = useState<Mode>(initial === 'off' ? 'off' : 'auto')
  const on = mode === 'auto'
  const provider = hasPhonePe ? t('tenantDetail.upi.phonePe') : upiId ? t('tenantDetail.upi.direct') : null
  const phonePe = hasPhonePe ? 'saved' : 'other'

  async function apply() {
    const next: Mode = on ? 'off' : 'auto'
    const res = await fetch(`/api/admin/ecom/${tenantId}/upi-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.upi.failed'))
    setMode(next)
    toast.success(next === 'auto' ? t('tenantDetail.upi.turnedOn') : t('tenantDetail.upi.turnedOff'))
    router.refresh()
  }

  return (
    <SettingRow
      title={t('tenantDetail.upi.title')}
      value={!on ? t('tenantDetail.upi.off') : provider ? t('tenantDetail.upi.onProvider', { provider }) : t('tenantDetail.upi.onNotSetUp')}
      hint={
        <>
          {upiId
            ? t.rich('tenantDetail.upi.hintId', { upiId, phonePe, mono: c => <span className="break-all font-mono">{c}</span> })
            : t('tenantDetail.upi.hintNoId', { phonePe })}
        </>
      }
    >
      <ActionButton
        action={{
          label: on ? t('tenantDetail.upi.turnOff') : t('tenantDetail.upi.turnOn'),
          icon: Power,
          danger: on,
          onClick: apply,
          confirm: {
            title: on ? t('tenantDetail.upi.turnOffTitle') : t('tenantDetail.upi.turnOnTitle'),
            message: on
              ? t('tenantDetail.upi.turnOffMessage')
              : provider
                ? t('tenantDetail.upi.collectsAgain', { provider })
                : t('tenantDetail.upi.appears'),
          },
        }}
      />
    </SettingRow>
  )
}
