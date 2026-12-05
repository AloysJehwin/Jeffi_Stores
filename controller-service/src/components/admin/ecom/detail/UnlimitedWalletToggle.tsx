'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Infinity as InfinityIcon } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

/** Grant or withdraw an unlimited wallet: charges never refused, still debited and recorded. Jeffi Stores' stays on. */
export default function UnlimitedWalletToggle({ tenantId, initial, locked }: { tenantId: string; initial: boolean; locked: boolean }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [unlimited, setUnlimited] = useState(initial)

  async function toggle() {
    const next = !unlimited
    const res = await fetch(`/api/admin/ecom/${tenantId}/wallet`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unlimited: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('walletAdmin.unlimited.updateFailed'))
    setUnlimited(next)
    toast.success(next ? t('walletAdmin.unlimited.granted') : t('walletAdmin.unlimited.restored'))
    router.refresh()
  }

  return (
    <SettingRow
      title={t('walletAdmin.unlimited.title')}
      value={unlimited ? t('walletAdmin.unlimited.on') : t('walletAdmin.unlimited.off')}
      hint={locked ? t('walletAdmin.unlimited.lockedHint') : t('walletAdmin.unlimited.hint')}
    >
      <ActionButton
        action={{
          label: unlimited ? t('walletAdmin.unlimited.turnOff') : t('walletAdmin.unlimited.turnOn'),
          icon: InfinityIcon,
          onClick: toggle,
          disabled: locked,
          confirm: {
            title: unlimited ? t('walletAdmin.unlimited.withdrawTitle') : t('walletAdmin.unlimited.grantTitle'),
            message: unlimited
              ? t('walletAdmin.unlimited.withdrawMessage')
              : t('walletAdmin.unlimited.grantMessage'),
          },
        }}
      />
    </SettingRow>
  )
}
