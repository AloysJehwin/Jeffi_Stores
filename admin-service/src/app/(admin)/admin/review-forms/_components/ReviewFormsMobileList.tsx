'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye, Trash2, ExternalLink, Link as LinkIcon, ClipboardList } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { badgeCls } from '@/components/admin/kit/tones'

interface FormRow {
  id: string
  title: string
  slug: string
  coupon_code: string | null
  submissions_count: number
  is_active: boolean
}

interface Props {
  forms: FormRow[]
  backUrl: string
  formsBase: string
}

export default function ReviewFormsMobileList({ forms, backUrl, formsBase }: Props) {
  const t = useTranslations('admin.customers')
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useHasScope('review_forms:write')

  const [selected, setSelected] = useState<FormRow | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const formUrl = (f: FormRow) => `${formsBase}/${f.slug}`

  async function copyLink(f: FormRow) {
    try {
      await navigator.clipboard.writeText(formUrl(f))
      showToast(t('reviewForms.mobile.linkCopied'), 'success')
    } catch {
      showToast(t('reviewForms.mobile.copyFailed'), 'error')
    }
  }

  async function deleteForm(f: FormRow) {
    const ok = await confirm({
      title: t('reviewForms.table.deleteForm'),
      message: t('reviewForms.mobile.deleteMessage', { title: f.title }),
      confirmLabel: t('reviewForms.table.delete'),
      variant: 'danger',
    })
    if (!ok || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/review-forms/${f.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('reviewForms.mobile.deleteFailed'), 'error')
        return
      }
      setSelected(null)
      showToast(t('reviewForms.mobile.deleted', { title: f.title }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  function buildActions(f: FormRow): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'open',
        label: t('reviewForms.mobile.openPublic'),
        icon: <ExternalLink className="w-4 h-4" />,
        onSelect: () => window.open(formUrl(f), '_blank', 'noopener,noreferrer'),
      },
      {
        key: 'copy',
        label: t('reviewForms.mobile.copyLink'),
        icon: <LinkIcon className="w-4 h-4" />,
        onSelect: () => copyLink(f),
      },
      {
        key: 'submissions',
        label: t('reviewForms.mobile.viewSubmissions'),
        icon: <ClipboardList className="w-4 h-4" />,
        onSelect: () => router.push(ap(`/admin/review-forms/${f.id}/submissions`)),
      },
    ]
    if (canWrite) {
      actions.push({
        key: 'delete',
        label: t('reviewForms.mobile.deleteForm'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => deleteForm(f),
      })
    }
    return actions
  }

  return (
    <div className="space-y-2">
      {forms.map(f => (
        <div key={f.id}>
          <MobileListCard ownId={f.id} ariaLabel={t('reviewForms.mobile.open', { title: f.title })} onTap={() => setSelected(f)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground truncate" title={f.title}>{f.title}</div>
                <div className="text-xs text-foreground-muted truncate" title={`/${f.slug}`}>/{f.slug}</div>
              </div>
              <span className={`flex-shrink-0 ${badgeCls(f.is_active ? 'green' : 'muted')}`}>
                {f.is_active ? t('reviewForms.active') : t('reviewForms.inactive')}
              </span>
            </div>
            <div className="text-xs text-foreground-muted mt-2">
              {t('reviewForms.mobile.summary', { coupon: f.coupon_code || t('reviewForms.none'), count: Number(f.submissions_count), n: String(f.submissions_count) })}
            </div>
          </MobileListCard>
        </div>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.title}
        subtitle={selected ? `/${selected.slug}` : undefined}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
          >
            {t('reviewForms.mobile.actions')}
          </button>
        }
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span className={badgeCls(selected.is_active ? 'green' : 'muted')}>
                {selected.is_active ? t('reviewForms.active') : t('reviewForms.inactive')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div>
                <p className="text-xs text-foreground-muted">{t('reviewForms.coupon')}</p>
                <p className="text-sm text-foreground font-medium break-words">{selected.coupon_code || t('reviewForms.none')}</p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('reviewForms.submissions')}</p>
                <p className="text-sm text-foreground font-medium">{selected.submissions_count}</p>
              </div>
            </div>
            <div className="border-t border-border-default pt-4">
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('reviewForms.mobile.shareableLink')}</p>
              <p className="text-sm text-accent-500 break-all">{formUrl(selected)}</p>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.title}
        actions={selected ? buildActions(selected) : []}
      />
    </div>
  )
}
