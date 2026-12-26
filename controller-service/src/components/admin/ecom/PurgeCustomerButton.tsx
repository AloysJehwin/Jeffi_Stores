'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { usePrompt } from '@/contexts/ConfirmContext'

// Hard-delete a dead store (terminated, rejected, or suspended with nothing left running) or an API workspace. Irreversible.

export interface PurgeTarget {
  id: string
  slug: string
  /** A Messaging and Documents workspace: the warning lists its data, not servers. */
  workspace?: boolean
}

export interface PurgeResult extends PurgeTarget {
  ok: boolean
  error?: string
}

export const PURGE_WARNING =
  'This deletes the store for good: its servers, its database snapshot and stored database password, its S3 backups and every control-plane record. There is no restore. The owner account, their bank / Razorpay linked account and onboarding answers are kept, so they can apply again.'

/** POST /api/admin/ecom/customers/<id>/purge for each store in turn; a failure doesn't stop the rest. */
export async function purgeCustomers(stores: PurgeTarget[]): Promise<PurgeResult[]> {
  const out: PurgeResult[] = []
  for (const s of stores) {
    try {
      const res = await fetch(`/api/admin/ecom/customers/${s.id}/purge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      const data = await res.json().catch(() => ({}))
      out.push(res.ok ? { ...s, ok: true } : { ...s, ok: false, error: data.error || `HTTP ${res.status}` })
    } catch {
      out.push({ ...s, ok: false, error: 'Network error' })
    }
  }
  return out
}

/** Asks for the slug to be typed, then deletes. Resolves true once deleted. */
export function usePurgeCustomer() {
  const prompt = usePrompt()
  const toast = useActionToast()
  const router = useRouter()
  const t = useTranslations('controller.console')
  return useCallback(
    async (store: PurgeTarget, onConfirmed?: () => void, after?: string) => {
      const { slug } = store
      const typed = await prompt({
        title: t('tenants.purge.title', { slug }),
        message: `${t(store.workspace ? 'tenants.purge.workspaceWarning' : 'tenants.purge.warning')}\n\n${t('tenants.purge.typeToConfirm', { slug })}`,
        placeholder: slug,
        confirmLabel: t('tenants.purge.confirm'),
      })
      if (typed == null) return false
      if (typed !== slug) {
        toast.error(t('tenants.purge.mismatch', { slug }))
        return false
      }
      onConfirmed?.()
      const [r] = await purgeCustomers([store])
      if (!r.ok) {
        toast.error(`${slug}: ${r.error === 'Network error' ? t('tenants.purge.networkError') : r.error}`)
        return false
      }
      toast.success(t('tenants.purge.deleted', { slug }))
      if (after) router.push(after)
      else router.refresh()
      return true
    },
    [prompt, toast, router, t]
  )
}

// afterHref: where to go once deleted (a detail page would 404 on refresh).
export default function PurgeCustomerButton({ tenantId, slug, workspace, variant = 'button', afterHref }: { tenantId: string; slug: string; workspace?: boolean; variant?: 'button' | 'menu'; afterHref?: string }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const purge = usePurgeCustomer()
  const [busy, setBusy] = useState(false)
  const run = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await purge({ id: tenantId, slug, workspace }, () => setBusy(true), afterHref)
    } finally {
      setBusy(false)
    }
  }
  const cls =
    variant === 'menu'
      ? 'flex w-full items-center gap-2 px-3 py-2 max-md:min-h-control text-start text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50'
      : 'inline-flex items-center justify-center gap-1.5 px-3 h-control-sm rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap transition-colors ' + phoneIcon
  return (
    <button type="button" onClick={run} disabled={busy} className={cls} title={t(workspace ? 'tenants.purge.workspaceButtonTitle' : 'tenants.purge.buttonTitle')}>
      <Trash2 className={variant === 'menu' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      {busy ? t('tenants.purge.deleting') : tc('actions.delete')}
    </button>
  )
}
