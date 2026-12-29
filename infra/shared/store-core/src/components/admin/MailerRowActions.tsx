'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import RowActions from '@/components/admin/RowActions'
import { useToast } from '@/contexts/ToastContext'

export default function MailerRowActions({
  id,
  title,
  viewHref,
  canDelete,
}: {
  id: string
  title: string
  viewHref: string
  canDelete: boolean
}) {
  const t = useTranslations('admin.customers')
  const router = useRouter()
  const { showToast } = useToast()

  async function deleteCampaign() {
    const res = await fetch(`/api/admin/mailer/${id}`, { method: 'DELETE' })
    // 423: another admin is editing this draft.
    if (res.status === 423) showToast((await res.json().catch(() => ({}))).error || t('campaignEditors.mailer.locked'), 'error')
    router.refresh()
  }

  return (
    <RowActions
      size="sm"
      actions={[
        { key: 'view', kind: 'view', label: t('campaignEditors.mailer.view'), href: viewHref },
        {
          key: 'delete',
          kind: 'delete',
          label: t('campaignEditors.mailer.deleteTitle'),
          scope: 'mailer:write',
          hidden: !canDelete,
          onSelect: deleteCampaign,
          confirm: {
            title: t('campaignEditors.mailer.deleteTitle'),
            message: t('campaignEditors.mailer.deleteMessage', { title }),
            confirmLabel: t('campaignEditors.mailer.delete'),
            variant: 'danger',
          },
        },
      ]}
    />
  )
}
