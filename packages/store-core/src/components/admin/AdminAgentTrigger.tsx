'use client'

import { useTranslations } from 'next-intl'
import { Bot } from 'lucide-react'
import { useAdminAgent } from '@/contexts/AdminAgentContext'

export default function AdminAgentTrigger() {
  const t = useTranslations('admin.core')
  const { enabled, open, onAgentPage, inlineChat, toggleAgent } = useAdminAgent()
  if (!enabled || onAgentPage || inlineChat) return null

  return (
    <button
      type="button"
      onClick={toggleAgent}
      aria-pressed={open}
      className={`relative hit-44 h-9 max-md:h-control w-9 max-md:w-control shrink-0 inline-flex items-center justify-center rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500 ${open ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
      title={t('agent.assistant')}
      aria-label={t('agent.toggle')}
    >
      <Bot className="w-5 h-5" />
    </button>
  )
}
