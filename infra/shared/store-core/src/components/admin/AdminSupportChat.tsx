'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import SupportConversation from '@/components/admin/support/SupportConversation'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { SupportSession } from '@/lib/support/types'

/** The customer page's support chat: their open conversation, else the latest one (read-only). */
export default function AdminSupportChat({ customerId }: { customerId: string; autoOpen?: boolean }) {
  const t = useTranslations('admin.core')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'none' | 'ready'>('loading')
  // Bumped by a live refresh: finds the conversation again (a new one may have opened), keeping it on a failed read.
  const [again, setAgain] = useState(0)
  useLiveRefresh(() => setAgain(n => n + 1))

  useEffect(() => {
    let off = false
    const find = async (filter: 'open' | 'closed') => {
      const r = await fetch(`/api/admin/support/sessions?customerId=${customerId}&filter=${filter}&limit=1`).catch(() => null)
      if (!r?.ok && again) throw new Error('failed')
      const d = r?.ok ? await r.json() : null
      return (d?.sessions as SupportSession[] | undefined)?.[0]?.id ?? null
    }
    ;(async () => {
      const id = (await find('open')) ?? (await find('closed'))
      if (off) return
      setSessionId(id)
      setState(id ? 'ready' : 'none')
    })().catch(() => {})
    return () => {
      off = true
    }
  }, [customerId, again])

  if (state === 'loading') return <div className="h-full flex items-center justify-center text-sm text-foreground-muted">{t('supportChat.loading')}</div>
  if (!sessionId) return <div className="h-full flex items-center justify-center text-sm text-foreground-muted p-6 text-center">{t('supportChat.none')}</div>
  return <SupportConversation sessionId={sessionId} inCustomerPage />
}
