'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useSendMessage } from '@/hooks/useSendMessage'
import { messageHasContent } from '@/lib/messaging/content-check'

/** Sends a draft or planned message now, after a question. Not there while the message has nothing to send. */
export default function DispatchCampaignButton({ message }: { message: { id: string; title: string; template_key: string; channels?: object | null } }) {
  const [done, setDone] = useState(false)
  const { send, busy } = useSendMessage()
  const canWrite = useCanWrite('mailer:write')
  const t = useTranslations('admin.marketing')

  if (!canWrite || !messageHasContent(message)) return null

  return (
    <button
      type="button"
      onClick={async () => setDone(await send(message))}
      disabled={busy || done}
      className="text-sm bg-accent-500 hover:bg-accent-600 text-white px-3 h-control-sm whitespace-nowrap rounded-lg font-medium transition-colors disabled:opacity-50"
    >
      {done ? t('messaging.new.footer.queuing') : t('messaging.new.footer.sendNow')}
    </button>
  )
}
