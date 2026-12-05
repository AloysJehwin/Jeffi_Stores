'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import RowActions from '@/components/admin/RowActions'
import { useToast } from '@/contexts/ToastContext'

export default function ServiceAccountRowActions({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const { showToast } = useToast()
  const t = useTranslations('admin.core')

  async function revoke() {
    const res = await fetch(`/api/admin/service-accounts/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      showToast((await res.json().catch(() => ({})))?.error || t('serviceAccounts.revoke.failed'), 'error')
      return
    }
    showToast(t('serviceAccounts.revoke.done', { name }), 'success')
    router.refresh()
  }

  return (
    <RowActions
      size="sm"
      actions={[
        {
          key: 'revoke',
          kind: 'revoke',
          label: t('serviceAccounts.revoke.confirm'),
          onSelect: revoke,
          confirm: {
            title: t('serviceAccounts.revoke.title'),
            message: t('serviceAccounts.revoke.message', { name }),
            confirmLabel: t('serviceAccounts.revoke.confirm'),
            variant: 'danger',
          },
        },
      ]}
    />
  )
}
