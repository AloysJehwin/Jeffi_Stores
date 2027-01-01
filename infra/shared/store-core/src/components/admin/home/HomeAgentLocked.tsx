import { useTranslations } from 'next-intl'
import { ArrowRight, Lock } from 'lucide-react'

export interface HomeAssistantOffer {
  /** The cheapest plan that has the assistant, or null when unknown. */
  planName: string | null
  /** The owner's plan page. */
  href: string
}

/** In the composer's place on a plan without the AI assistant: what it does and the plan that has it. Owner only. */
export default function HomeAgentLocked({ planName, href }: HomeAssistantOffer) {
  const t = useTranslations('admin.core')
  return (
    <a
      href={href}
      data-tour="home.agentLocked"
      className="mx-4 mb-4 flex items-center gap-3 rounded-2xl border border-border-default bg-surface-elevated px-4 py-3 text-start shadow-sm hover:border-border-secondary md:mx-0"
    >
      <Lock className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground-muted">{t('home.ask')}</span>
        <span className="mt-0.5 block text-xs text-foreground-secondary">{planName ? t('home.locked.from', { plan: planName }) : t('home.locked.higher')}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent-600">
        {t('home.locked.see')}
        <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
      </span>
    </a>
  )
}
