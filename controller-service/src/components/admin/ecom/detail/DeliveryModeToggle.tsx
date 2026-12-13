'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeftRight } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

const LABEL = { delhivery: 'Delhivery', shiprocket: 'Shiprocket' } as const

export default function DeliveryModeToggle({ tenantId, initial, hasOwnCreds, carrier = 'delhivery' }: { tenantId: string; initial: boolean; hasOwnCreds: boolean; carrier?: keyof typeof LABEL }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  const [own, setOwn] = useState(initial)
  const v = { carrier: LABEL[carrier] }

  // Turning ON needs a connected token; the API refuses it too (409).
  const canEnable = own || hasOwnCreds

  async function toggle() {
    const next = !own
    const res = await fetch(`/api/admin/ecom/${tenantId}/delivery-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(carrier === 'shiprocket' ? { own_shiprocket: next } : { own_delhivery: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.deliveryMode.failed'))
    setOwn(next)
    toast.success(next ? t('tenantDetail.deliveryMode.ownToast', v) : t('tenantDetail.deliveryMode.platformToast', v))
    router.refresh()
  }

  return (
    <SettingRow
      title={t('tenantDetail.deliveryMode.title', v)}
      value={own ? t('tenantDetail.deliveryMode.own', v) : t('tenantDetail.deliveryMode.platform')}
      hint={canEnable ? undefined : t('tenantDetail.deliveryMode.connectFirst', v)}
    >
      <ActionButton
        action={{
          label: own ? t('tenantDetail.deliveryMode.switchPlatform') : t('tenantDetail.deliveryMode.switchOwn', v),
          icon: ArrowLeftRight,
          onClick: toggle,
          disabled: !canEnable,
          confirm: { title: t('tenantDetail.deliveryMode.confirmTitle'), message: own ? t('tenantDetail.deliveryMode.confirmPlatform', v) : t('tenantDetail.deliveryMode.confirmOwn', v) },
        }}
      />
    </SettingRow>
  )
}
