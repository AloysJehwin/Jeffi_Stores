'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

type Audience = { audience_type: string; audience_filter: unknown; push: boolean }

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) })

/**
 * Sending a message by hand always asks first and names its recipients. Only a press sends one from the browser; planned
 * ones go out by the dispatch-mailer job.
 */
export function useSendMessage() {
  const t = useTranslations('admin.marketing')
  const confirm = useConfirm()
  const { showToast } = useToast()
  const { number } = useStoreFormatters()
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  const failed = (error?: string) => (showToast(error || t('messaging.mobile.sendError'), 'error'), false)

  const once = async (work: () => Promise<boolean>) => {
    if (busy) return false
    setBusy(true)
    try {
      return await work()
    } catch {
      return failed()
    } finally {
      setBusy(false)
    }
  }

  const question = async (title: string, audience: Audience) => {
    const res = await post('/api/admin/mailer/audience-preview', { ...audience, limit: 1 })
    if (!res.ok) return failed()
    const reach = await res.json()
    const count = (Number(reach.count) || 0) + (Number(reach.push?.signedOut) || 0)
    if (!count) return failed(t('messaging.new.recipients.noMatch'))
    return confirm({
      title: t('messaging.send.title', { title }),
      message: t('messaging.send.message', { count: number(count) }),
      confirmLabel: t('messaging.new.footer.sendNow'),
    })
  }

  return {
    busy,
    /** True on a yes; nobody to send to counts as a no and says so. */
    ask: (title: string, audience: Audience) => once(() => question(title, audience)),
    /** Asks, then sends a saved draft or planned message now. True once it is on its way. */
    send: (message: { id: string; title: string }) =>
      once(async () => {
        const found = await fetch(`/api/admin/mailer/${message.id}`, { credentials: 'include' })
        const { campaign } = found.ok ? await found.json() : { campaign: null }
        if (!campaign) return failed()
        const { audience_type, audience_filter, channels } = campaign
        if (!(await question(message.title, { audience_type, audience_filter, push: !!channels?.push }))) return false
        const res = await post(`/api/admin/mailer/${message.id}/send`, { dispatchNow: true })
        if (!res.ok) return failed((await res.json().catch(() => ({}))).error)
        router.refresh()
        return true
      }),
  }
}
