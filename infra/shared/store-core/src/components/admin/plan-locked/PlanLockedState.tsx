import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Lock } from 'lucide-react'
import { Card, LoadingTable, LoadingToolbar, PageBody, PageHeader, PageIcon } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'

export interface PlanLockedStateProps {
  feature: string
  /** What the page does (the scope's description). */
  description: string
  benefits: string[]
  /** Humanised plan name that includes it, or null when unknown. */
  planName: string | null
  /** The owner's plan page; null for anyone who isn't the store owner. */
  upgradeUrl: string | null
}

const cta = 'control-lg inline-flex items-center justify-center whitespace-nowrap bg-accent-500 font-medium text-white hover:bg-accent-600'

/** The screen a plan-locked admin page shows in place of itself. Server-safe. */
export default function PlanLockedState({ feature, description, benefits, planName, upgradeUrl }: PlanLockedStateProps) {
  const t = useTranslations('admin.core')
  const included: ReactNode = planName
    ? t.rich('planLocked.includedIn', { name: planName, b: c => <strong className="font-semibold text-foreground">{c}</strong> })
    : t('planLocked.higherPlan')
  return (
    <PageBody>
      <PageHeader
        media={
          <PageIcon>
            <Lock className="h-5 w-5" />
          </PageIcon>
        }
        title={feature}
        description={description}
        badges={<span className={badgeCls('muted')}>{t('planLocked.badge')}</span>}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-2">
          <Card title={t('planLocked.whatYouGet')}>
            {benefits.length > 0 && (
              <ul className="space-y-2.5">
                {benefits.map(b => (
                  <li key={b} className="flex items-start gap-2.5 text-sm text-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-500" aria-hidden />
                    {b}
                  </li>
                ))}
              </ul>
            )}
            <p className={`text-sm text-foreground-muted ${benefits.length > 0 ? 'mt-4' : ''}`}>{included}</p>
            <div className="mt-4">
              {upgradeUrl ? (
                <a href={upgradeUrl} className={cta}>
                  {t('planLocked.upgrade')}
                </a>
              ) : (
                <p className="text-sm font-medium text-foreground">{t('planLocked.askOwner')}</p>
              )}
            </div>
          </Card>
        </div>
        <div className="min-w-0 lg:col-span-3">
          <div
            aria-hidden
            data-testid="plan-locked-preview"
            className="pointer-events-none select-none space-y-3 opacity-50 [mask-image:linear-gradient(to_bottom,black_40%,transparent)]"
          >
            <LoadingToolbar filters={2} />
            <LoadingTable columns={[t('planLocked.columns.name'), t('planLocked.columns.status'), t('planLocked.columns.updated')]} rows={5} />
          </div>
        </div>
      </div>
    </PageBody>
  )
}
