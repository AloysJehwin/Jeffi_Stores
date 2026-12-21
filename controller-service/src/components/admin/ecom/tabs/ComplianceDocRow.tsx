'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, ClipboardCheck, Eye, Pencil, X } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import IconButton from '@/components/ui/IconButton'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'

/**
 * One licence or KYB document on the KYC tab: approve or reject it with an optional note the owner sees; a lapsed one
 * can only be rejected. `check` is its automatic check, shown under it.
 */
export default function ComplianceDocRow({
  tenantId,
  docId,
  version,
  name,
  pending,
  lapsed,
  badge,
  detail,
  review,
  check,
  href,
}: {
  tenantId: string
  docId: string
  /** The file shown (its S3 key): a copy the owner sends meanwhile is not decided unseen. */
  version?: string
  name: string
  /** Not reviewed yet. */
  pending: boolean
  /** Past its date: only the renewed one the owner sends can be approved. */
  lapsed: boolean
  badge: ReactNode
  detail: ReactNode
  /** Who decided and when, with the note. */
  review?: ReactNode
  check?: ReactNode
  href: string
}) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')

  async function decide(decision: 'approved' | 'rejected') {
    const res = await fetch(`/api/admin/ecom/kyc/${tenantId}/doc/${docId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, note: note.trim() || undefined, version }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantTabs.shared.failed'))
    toast.success(t(`tenantTabs.kyc.docRow.${decision}Toast`, { name }))
    setOpen(false)
    setNote('')
    router.refresh()
  }

  return (
    <li className="py-2.5 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 min-w-0">
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground break-words">{name}</div>
          <div className="text-xs text-foreground-muted break-words">{detail}</div>
          {review && <div className="mt-0.5 text-xs text-foreground-muted break-words">{review}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-1">{badge}</span>
          <IconButton size="sm" icon={Eye} label={t('tenantTabs.shared.view')} href={href} target="_blank" />
          {!open && <IconButton size="sm" icon={pending ? ClipboardCheck : Pencil} label={pending ? t('tenantTabs.kyc.docRow.review') : t('tenantTabs.kyc.docRow.change')} onClick={() => setOpen(true)} />}
        </div>
      </div>
      {check}
      {open && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={1000}
            placeholder={t('tenantTabs.kyc.docRow.notePlaceholder')}
            aria-label={t('tenantTabs.kyc.docRow.noteLabel', { name })}
            className="field-md min-w-0 flex-1 basis-56 border border-border-default bg-surface text-foreground"
          />
          <AIEnrichButton placement="inline" fieldLabel={t('tenantTabs.kyc.docRow.notePlaceholder')} value={note} onChange={v => setNote(v.slice(0, 1000))} scope="settings:write" endpoint={controllerEnrichEndpoint('tenants')} format="plain" maxLength={1000} context={`Jeffi Stores is reviewing a store owner's "${name}" (a licence or KYB document) on its ecom platform in India. This optional note goes to the owner with the approval or rejection; when rejecting, it says what was wrong and what to upload instead.`} />
          <ActionButton variant="primary" action={{ label: t('tenantTabs.shared.approve'), icon: Check, disabled: lapsed, onClick: () => decide('approved') }} />
          <ActionButton action={{ label: t('tenantTabs.shared.reject'), icon: X, danger: true, onClick: () => decide('rejected') }} />
          <ActionButton
            action={{
              label: t('tenantTabs.shared.cancel'),
              onClick: () => {
                setOpen(false)
                setNote('')
              },
            }}
          />
          {lapsed && <p className="basis-full text-xs text-foreground-muted">{t('tenantTabs.kyc.docRow.lapsed')}</p>}
        </div>
      )}
    </li>
  )
}
