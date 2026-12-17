'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import BankProofsClient from './BankProofsClient'
import UpiConfirmationsClient from './UpiConfirmationsClient'

type Tab = 'upi' | 'bank'

export default function PaymentConfirmationsTabs() {
  const t = useTranslations('admin.commerce')
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab: Tab = searchParams.get('tab') === 'bank' ? 'bank' : 'upi'
  const tabs: { id: Tab; label: string }[] = [
    { id: 'upi', label: t('financial.confirmations.tabs.upi') },
    { id: 'bank', label: t('financial.confirmations.tabs.bank') },
  ]

  return (
    <div className="space-y-5">
      <div data-tour="upi.tabs">
        <Tabs tabs={tabs} value={tab} onChange={next => router.replace(next === 'bank' ? `${pathname}?tab=bank` : pathname, { scroll: false })} />
      </div>
      {tab === 'bank' ? <BankProofsClient /> : <UpiConfirmationsClient />}
    </div>
  )
}
