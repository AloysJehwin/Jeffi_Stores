'use client'

import { useTranslations } from 'next-intl'
import { Check, Loader2 } from 'lucide-react'
import type { CustomStage } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'

// A design while something is being made: what, the way there, and that the owner may close the page while it goes
// on (it is told nowhere else: no mail, no message). Nothing to press; the page looks again by itself.

// i18n-keys: controller.ecom.showcaseCustom.working.*
// i18n-keys: controller.ecom.showcaseCustom.steps.*
const STEPS: CustomStage[] = ['wishes', 'openings', 'choose', 'building', 'checking', 'ready']

export default function Working({ stage, code }: { stage: CustomStage; code: string | null }) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const at = stage === 'changing' ? STEPS.length - 1 : STEPS.indexOf(stage)
  const slow = code === 'ai_down' ? t('working.aiDown') : code === 'retrying' ? t('working.retrying') : null
  return (
    <Card title={t(`working.${stage}`)}>
      <div className="flex items-start gap-4">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-amber-soft ecom-accent-text">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1 text-sm text-foreground-secondary" role="status">
          {slow && <p className="text-foreground">{slow}</p>}
          <p>{t('working.note')}</p>
          <p>{t('working.liveStays')}</p>
        </div>
      </div>
      {stage !== 'changing' && (
        <ol className="mt-5 flex flex-wrap gap-x-4 gap-y-2 border-t border-border-default pt-5 text-xs">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === at ? 'step' : undefined} className={`inline-flex items-center gap-1.5 ${i < at ? 'text-foreground' : i === at ? 'font-semibold text-foreground' : 'text-foreground-muted'}`}>
              {i < at ? <Check className="h-3.5 w-3.5 ecom-accent-text" aria-hidden /> : <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${i === at ? 'ecom-accent-bg' : 'bg-border-default'}`} />}
              {t(`steps.${s}`)}
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}
