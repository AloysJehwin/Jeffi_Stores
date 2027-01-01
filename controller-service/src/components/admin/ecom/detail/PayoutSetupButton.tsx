'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Landmark } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'

/** Sets up a store's Razorpay Route account (account, stakeholder, bank) again. */
export default function PayoutSetupButton({ tenantId }: { tenantId: string }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')

  async function run() {
    const res = await fetch(`/api/admin/ecom/${tenantId}/payout-account`, { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.payoutSetup.failed'))
    const problems = (data.problems ?? []) as { part: string; reason: string }[]
    // i18n-keys: controller.console.tenantDetail.payoutSetup.parts.*
    if (problems.length) toast.error(problems.map(p => `${t(`tenantDetail.payoutSetup.parts.${p.part}` as never)}: ${p.reason}`).join(' · '))
    else toast.success(t('tenantDetail.payoutSetup.done'))
    router.refresh()
  }

  return <ActionButton action={{ label: t('tenantDetail.payoutSetup.action'), icon: Landmark, onClick: run }} />
}
