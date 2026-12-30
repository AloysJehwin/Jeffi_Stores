import { Check, CheckCheck, CircleAlert, Clock } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { MessageStatus } from '@/lib/support/types'

/** WhatsApp-style receipt: clock while sending, ✓ sent, ✓✓ delivered, blue ✓✓ seen, ! failed. */
export default function Ticks({ status, className = '' }: { status: MessageStatus; className?: string }) {
  const t = useTranslations('ui.chat')
  // i18n-keys: ui.chat.ticks.*
  const label = t(`ticks.${status}`)
  const c = `w-3.5 h-3.5 shrink-0 ${className}`
  const icon =
    status === 'sending' ? (
      <Clock className={c} />
    ) : status === 'sent' ? (
      <Check className={c} />
    ) : status === 'delivered' ? (
      <CheckCheck className={c} />
    ) : status === 'read' ? (
      <CheckCheck className={`${c} !text-sky-400`} />
    ) : (
      <CircleAlert className={`${c} !text-red-500`} />
    )
  return (
    <span title={label} aria-label={label} className="inline-flex">
      {icon}
    </span>
  )
}
