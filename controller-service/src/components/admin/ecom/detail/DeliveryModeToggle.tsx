'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeftRight } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

export default function DeliveryModeToggle({ tenantId, initial, hasOwnCreds }: { tenantId: string; initial: boolean; hasOwnCreds: boolean }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  const [ownDelhivery, setOwnDelhivery] = useState(initial)

  // Turning ON needs a connected token; the API refuses it too (409).
  const canEnable = ownDelhivery || hasOwnCreds

  async function toggle() {
    const next = !ownDelhivery
    const res = await fetch(`/api/admin/ecom/${tenantId}/delivery-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ own_delhivery: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.deliveryMode.failed'))
    setOwnDelhivery(next)
    toast.success(next ? t('tenantDetail.deliveryMode.ownToast') : t('tenantDetail.deliveryMode.platformToast'))
    router.refresh()
  }

  return (
    <SettingRow
      title={t('tenantDetail.deliveryMode.title')}
      value={ownDelhivery ? t('tenantDetail.deliveryMode.own') : t('tenantDetail.deliveryMode.platform')}
      hint={canEnable ? undefined : t('tenantDetail.deliveryMode.connectFirst')}
    >
      <ActionButton
        action={{
          label: ownDelhivery ? t('tenantDetail.deliveryMode.switchPlatform') : t('tenantDetail.deliveryMode.switchOwn'),
          icon: ArrowLeftRight,
          onClick: toggle,
          disabled: !canEnable,
          confirm: { title: t('tenantDetail.deliveryMode.confirmTitle'), message: ownDelhivery ? t('tenantDetail.deliveryMode.confirmPlatform') : t('tenantDetail.deliveryMode.confirmOwn') },
        }}
      />
    </SettingRow>
  )
}
