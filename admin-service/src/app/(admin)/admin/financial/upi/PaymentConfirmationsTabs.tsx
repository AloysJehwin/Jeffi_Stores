'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import BankProofsClient from './BankProofsClient'
import UpiConfirmationsClient from './UpiConfirmationsClient'

type Tab = 'upi' | 'bank'

export default function PaymentConfirmationsTabs() {
  const t = useTranslations('admin.commerce')
  const searchParams = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  // UPI is India's. Elsewhere the page is the bank transfer queue alone.
  const india = useStoreIsIndia()
  const tab: Tab = !india || searchParams.get('tab') === 'bank' ? 'bank' : 'upi'
  // Proofs for PayPal, Wise and the other manual methods share the bank transfer queue.
  const manual = !!useStoreConfig().flags.manualPaymentsEnabled
  const tabs: { id: Tab; label: string }[] = [
    { id: 'upi', label: t('financial.confirmations.tabs.upi') },
    { id: 'bank', label: manual ? t('manualPay.tab') : t('financial.confirmations.tabs.bank') },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      {india && (
        <div data-tour="upi.tabs">
          <Tabs tabs={tabs} value={tab} onChange={next => tabReplace(next === 'bank' ? `${pathname}?tab=bank` : pathname, { scroll: false })} />
        </div>
      )}
      <ListBusy nav={false} busy={tabPending}>{tab === 'bank' ? <BankProofsClient /> : <UpiConfirmationsClient />}</ListBusy>
    </div>
  )
}
