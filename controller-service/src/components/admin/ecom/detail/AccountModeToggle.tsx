'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeftRight } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

export default function AccountModeToggle({ tenantId, initial, hasOwnCreds }: { tenantId: string; initial: boolean; hasOwnCreds: boolean }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  const [ownRazorpay, setOwnRazorpay] = useState(initial)

  // Turning ON needs connected creds; the API refuses it too (409).
  const canEnable = ownRazorpay || hasOwnCreds

  async function toggle() {
    const next = !ownRazorpay
    const res = await fetch(`/api/admin/ecom/${tenantId}/account-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ own_razorpay: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.accountMode.failed'))
    setOwnRazorpay(next)
    toast.success(next ? t('tenantDetail.accountMode.ownToast') : t('tenantDetail.accountMode.centralToast'))
    router.refresh()
  }

  return (
    <SettingRow
      title={t('tenantDetail.accountMode.title')}
      value={ownRazorpay ? t('tenantDetail.accountMode.own') : t('tenantDetail.accountMode.platform')}
      hint={canEnable ? undefined : t('tenantDetail.accountMode.connectFirst')}
    >
      <ActionButton
        action={{
          label: ownRazorpay ? t('tenantDetail.accountMode.switchPlatform') : t('tenantDetail.accountMode.switchOwn'),
          icon: ArrowLeftRight,
          onClick: toggle,
          disabled: !canEnable,
          confirm: { title: t('tenantDetail.accountMode.confirmTitle'), message: ownRazorpay ? t('tenantDetail.accountMode.confirmPlatform') : t('tenantDetail.accountMode.confirmOwn') },
        }}
      />
    </SettingRow>
  )
}
