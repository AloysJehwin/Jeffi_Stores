'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'

/** Sends a message now, on a press only: planned ones go out by the dispatch-mailer job, drafts wait. */
export default function DispatchCampaignButton({ id }: { id: string }) {
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('mailer:write')
  const t = useTranslations('admin.customers')

  async function dispatch() {
    if (loading || done) return
    setLoading(true)
    const res = await fetch(`/api/admin/mailer/${id}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dispatchNow: true }),
    })
    if (res.status === 423) {
      // Another admin holds this draft; only they can send it.
      showToast((await res.json().catch(() => ({}))).error || t('campaigns.dispatch.locked'), 'error')
      setLoading(false)
      return
    }
    setDone(true)
    setLoading(false)
    router.refresh()
  }

  if (!canWrite) return null

  return (
    <button
      type="button"
      onClick={dispatch}
      disabled={loading || done}
      className="text-sm bg-accent-500 hover:bg-accent-600 text-white px-3 h-control-sm whitespace-nowrap rounded-lg font-medium transition-colors disabled:opacity-50"
    >
      {loading ? t('campaigns.dispatch.sending') : done ? t('campaigns.dispatch.sent') : t('campaigns.dispatch.send')}
    </button>
  )
}
