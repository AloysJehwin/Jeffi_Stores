'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Infinity as InfinityIcon } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import SettingRow from './SettingRow'

/** Grant or withdraw an unlimited wallet: charges never refused, still debited and recorded. Jeffi Stores' stays on. */
export default function UnlimitedWalletToggle({ tenantId, initial, locked }: { tenantId: string; initial: boolean; locked: boolean }) {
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
    if (!res?.ok) return toast.error(data?.error || 'Failed to update the wallet')
    setUnlimited(next)
    toast.success(next ? 'Wallet is now unlimited' : 'Wallet limit restored')
    router.refresh()
  }

  return (
    <SettingRow
      title="Unlimited wallet"
      value={unlimited ? 'On: charges are never refused' : 'Off: charges stop at the wallet floor'}
      hint={locked ? 'Always on for Jeffi Stores. Usage is still debited and recorded.' : 'Usage is still debited and recorded.'}
    >
      <ActionButton
        action={{
          label: unlimited ? 'Turn off' : 'Turn on',
          icon: InfinityIcon,
          onClick: toggle,
          disabled: locked,
          confirm: {
            title: unlimited ? 'Withdraw the unlimited wallet?' : 'Grant an unlimited wallet?',
            message: unlimited
              ? 'Charges will be refused again when the balance is below the floor.'
              : 'Charges will never be refused for this tenant, whatever the balance. They are still debited and recorded.',
          },
        }}
      />
    </SettingRow>
  )
}
