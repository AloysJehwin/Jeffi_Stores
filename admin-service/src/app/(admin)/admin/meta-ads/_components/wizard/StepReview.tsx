'use client'

import { useTranslations } from 'next-intl'
import { CheckCircle2 } from 'lucide-react'
import { goalOf, scheduleDays, type MadsWizardBootstrap } from '@/lib/meta-ads/campaign-spec'
import { toYmd, type Creative, type Spec } from './draft'

export interface Outcome {
  ok: boolean
  preview: boolean
  summary: string
  problems: string[]
  after?: { estimate?: { lower: number; upper: number } | null } | null
  result?: { campaignId: string; adsetId: string; creativeId: string; adId: string }
}

export function Problems({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm" role="status">
      <p className="mb-1 font-medium text-red-600 dark:text-red-400">{title}</p>
      <ul className="list-disc space-y-0.5 ps-5 break-words">
        {items.map(p => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  )
}

export default function StepReview({ spec, b, problems, outcome }: { spec: Spec; b: MadsWizardBootstrap; problems: string[]; outcome: Outcome | null }) {
  const t = useTranslations('admin.marketing')
  const a = spec.audience
  const c = spec.creative as Creative
  const goal = goalOf({ objective: spec.objective, goal: spec.goal ?? null })
  const bud = spec.budget
  const days = bud.type === 'lifetime' ? scheduleDays({ start: spec.schedule.start ?? null, end: spec.schedule.end ?? null }) : null
  const when = (iso: string | null | undefined, none: string) => (iso ? toYmd(iso) : none)
  const plat = (spec.placements.platforms ?? []).map(p => t(`metaAds.wizard.platform.${p}`)).join(', ')
  // i18n-keys: admin.marketing.metaAds.wizard.{objective,goal,level,budgetType,gender,kind}.*
  const rows: [string, string][] = [
    [t('metaAds.wizard.review.campaign'), `${spec.name.trim() || t('metaAds.wizard.review.unnamed')} · ${t(`metaAds.wizard.objective.${spec.objective}`)} · ${t(`metaAds.wizard.goal.${goal}`)}`],
    [
      t('metaAds.wizard.review.budget'),
      t('metaAds.wizard.review.budgetLine', {
        amount: `${bud.amount} ${b.currency}`,
        type: t(`metaAds.wizard.budgetType.${bud.type}`).toLowerCase(),
        level: t(`metaAds.wizard.level.${bud.level}`),
      }) + (days ? ` · ${t('metaAds.wizard.review.overDays', { days })}` : ''),
    ],
    [t('metaAds.wizard.review.schedule'), `${when(spec.schedule.start, t('metaAds.wizard.review.onLaunch'))} - ${when(spec.schedule.end, t('metaAds.wizard.review.noEnd'))}`],
    [t('metaAds.wizard.review.locations'), a.locations.map(l => l.name).join(', ') || '-'],
    [
      t('metaAds.wizard.review.audience'),
      a.advantage
        ? t('metaAds.wizard.review.audienceAdvantage', { min: a.ageMin })
        : t('metaAds.wizard.review.audienceManual', { min: a.ageMin, max: a.ageMax, gender: t(`metaAds.wizard.gender.${a.gender ?? 'all'}`).toLowerCase() }),
    ],
    [t('metaAds.wizard.review.placements'), spec.placements.automatic ?? true ? t('metaAds.wizard.audience.automatic') : plat || '-'],
    [
      t('metaAds.wizard.review.creative'),
      c.kind === 'catalog'
        ? t('metaAds.wizard.review.catalogAd', { set: b.productSets.find(s => s.id === c.productSetId)?.name ?? '-' })
        : t('metaAds.wizard.review.imageAd', { headline: c.headline || '-' }),
    ],
    [t('metaAds.wizard.review.runsFrom'), b.page ? b.page.name ?? b.page.id : '-'],
  ]
  const est = outcome?.after?.estimate
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-[9rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-foreground-muted">{k}</dt>
            <dd className="[overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs">{t('metaAds.wizard.review.pausedNote')}</p>
      <Problems title={t('metaAds.wizard.review.fixFirst')} items={problems} />
      {outcome && (
        <div className={`rounded-lg border p-3 ${outcome.ok ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-red-500/40 bg-red-500/5'}`} role="status">
          <p className="flex items-center gap-2 font-medium">
            {outcome.ok && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            {outcome.summary || (outcome.ok ? t('metaAds.wizard.review.accepted') : t('metaAds.wizard.review.refused'))}
          </p>
          {outcome.preview && outcome.ok && (
            <p className="mt-1 text-xs text-foreground-muted">
              {est ? t('metaAds.wizard.review.estimate', { lower: est.lower.toLocaleString(), upper: est.upper.toLocaleString() }) : t('metaAds.wizard.review.noEstimate')}
            </p>
          )}
          {!outcome.ok && outcome.problems.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 ps-5 text-xs break-words">
              {outcome.problems.map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
