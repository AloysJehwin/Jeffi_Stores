'use client'

import { useState } from 'react'
import { Unplug } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'

export default function GoogleSheetDisconnect({
  onDone,
  disabled,
}: {
  onDone: (result: { kind: 'ok' | 'err'; text: string }) => void
  disabled?: boolean
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('products')
  const { showConfirm } = useToast()
  const [working, setWorking] = useState(false)
  if (!canWrite) return null

  const disconnect = async () => {
    const ok = await showConfirm({
      title: t('dataSource.disconnect.title'),
      message: t('dataSource.disconnect.message'),
      confirmText: t('dataSource.disconnect.action'),
      cancelText: tc('actions.cancel'),
      type: 'warning',
    })
    if (!ok) return
    setWorking(true)
    try {
      const res = await fetch('/api/admin/data-source/google/disconnect', { method: 'POST', credentials: 'include' })
      const body = await res.json().catch(() => ({}))
      onDone(
        res.ok
          ? { kind: 'ok', text: t('dataSource.disconnect.done', { count: body.released ?? 0 }) }
          : { kind: 'err', text: body.error || t('dataSource.disconnect.failed', { status: res.status }) }
      )
    } catch {
      onDone({ kind: 'err', text: t('dataSource.disconnect.dropped') })
    } finally {
      setWorking(false)
    }
  }

  const busy = working || disabled
  return (
    <button
      type="button"
      onClick={disconnect}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 max-md:min-h-control text-sm font-medium text-red-500 whitespace-nowrap ${busy ? 'opacity-60 cursor-wait' : 'hover:bg-red-500/10'}`}
    >
      <Unplug className="w-4 h-4" /> {working ? t('dataSource.disconnect.working') : t('dataSource.disconnect.action')}
    </button>
  )
}
