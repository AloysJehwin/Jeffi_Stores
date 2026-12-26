import { useTranslations } from 'next-intl'
import { LoadingLines, Sk } from '@/components/admin/kit/skeleton'
import { LoadingCard } from '../../products/_components/loading-parts'

const card = 'rounded-xl border border-border-default bg-surface-elevated'
const h3 = 'mb-3 text-sm font-semibold uppercase tracking-wide text-foreground'
const label = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-foreground-muted'

function Collapsed({ title }: { title: string }) {
  return (
    <div className={`px-5 py-3 ${card}`}>
      <span className="text-sm font-semibold text-foreground">{title}</span>
    </div>
  )
}

function EmailPreview({ title }: { title: string }) {
  const t = useTranslations('admin.customers')
  return (
    <div className={`p-5 ${card}`}>
      <h3 className={h3}>{title}</h3>
      <div className="overflow-hidden rounded-lg border border-border-default">
        <div className="flex items-center gap-1 border-b border-border-default bg-surface-secondary px-4 py-2 text-xs">
          <span className="text-foreground-muted">{t('campaigns.form.subject')}</span>
          <Sk className="h-3 w-48" />
        </div>
        <Sk className="h-[520px] rounded-none" />
      </div>
    </div>
  )
}

/** The campaign view page body (summary, performance, panels beside the email preview). */
export function CampaignViewLoading() {
  const t = useTranslations('admin.customers')
  const rows = [t('campaigns.view.delay'), t('campaigns.view.discount'), t('campaigns.form.emailTemplate'), t('campaigns.view.bodyMode'), t('campaigns.view.lastRun')]
  const stats = [t('campaigns.stats.sent'), t('campaigns.stats.opened'), t('campaigns.stats.clicked'), t('campaigns.stats.converted'), t('campaigns.stats.revenue'), t('campaigns.stats.unsub')]
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy="true">
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 xl:grid-cols-2">
        <div className="space-y-5 max-md:space-y-4">
          <div className={`p-5 ${card}`}>
            <Sk className="h-6 w-48" />
            <Sk className="mt-2 h-4 w-64 max-w-full" />
            <div className="mt-4">
              {rows.map(l => (
                <div key={l} className="flex items-center justify-between gap-4 border-b border-border-default py-2 last:border-0">
                  <span className="text-xs font-medium text-foreground-muted">{l}</span>
                  <Sk className="h-3.5 w-24" />
                </div>
              ))}
            </div>
          </div>
          <div className={`p-5 ${card}`}>
            <h3 className={h3}>{t('campaigns.view.performance')}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {stats.map(l => (
                <div key={l}>
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted">{l}</p>
                  <Sk className="mt-1 h-6 w-12" />
                </div>
              ))}
            </div>
          </div>
          <Collapsed title={t('campaigns.ops.eligible')} />
          <Collapsed title={t('campaigns.ops.recentSends')} />
        </div>
        <div className="space-y-5 max-md:space-y-4">
          <EmailPreview title={t('campaigns.channel.email')} />
        </div>
      </div>
      <LoadingCard title={t('campaigns.view.changeLog')} hint={t('campaigns.view.changeLogHint')}>
        <LoadingLines lines={3} />
      </LoadingCard>
    </div>
  )
}

/** The campaign editor body (AI rewrite, settings beside the preview, scenario, send test). */
export function CampaignEditLoading() {
  const t = useTranslations('admin.customers')
  const emailBody = t('campaigns.form.emailBody')
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy="true">
      <div className={`space-y-3 p-5 ${card}`}>
        <p className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('campaigns.form.regenerateAi')}</p>
        <div className="flex gap-2">
          <Sk className="h-control flex-1 rounded-lg" />
          <Sk className="h-control w-24 rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <div className={`p-5 ${card}`}>
          <Sk className="h-6 w-48" />
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {[t('campaigns.form.delayHours'), t('campaigns.form.discountPercent'), t('campaigns.form.assignCoupon'), t('campaigns.form.emailTemplate')].map(l => (
              <div key={l}>
                <p className={label}>{l}</p>
                <Sk className="h-control rounded-lg" />
              </div>
            ))}
          </div>
          <div className="mt-4 space-y-4">
            {[t('campaigns.form.subjectLine'), emailBody].map(l => (
              <div key={l}>
                <p className={label}>{l}</p>
                <Sk className={`rounded-lg ${l === emailBody ? 'h-40' : 'h-control'}`} />
              </div>
            ))}
          </div>
        </div>
        <EmailPreview title={t('campaigns.form.preview')} />
      </div>
      <div className={`p-5 ${card}`}>
        <h3 className={h3}>{t('campaigns.form.scenarioParams')}</h3>
        <p className={label}>{t('campaigns.form.scenarioTrigger')}</p>
        <Sk className="h-control rounded-lg" />
      </div>
      <div className={`p-5 ${card}`}>
        <h3 className={h3}>{t('campaigns.form.sendTest')}</h3>
        <div className="flex gap-2">
          <Sk className="h-control flex-1 rounded-lg" />
          <Sk className="h-control w-24 rounded-lg" />
        </div>
      </div>
    </div>
  )
}

/** The new-campaign form (AI generate, fields beside the preview). */
export function NewCampaignLoading() {
  const t = useTranslations('admin.customers')
  const emailBody = t('campaigns.form.emailBody')
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy="true">
      <div className={`space-y-3 p-5 ${card}`}>
        <p className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('campaigns.form.generateAi')}</p>
        <div className="flex gap-2">
          <Sk className="h-control flex-1 rounded-lg" />
          <Sk className="h-control w-24 rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <div className={`space-y-4 p-5 ${card}`}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[t('campaigns.form.campaignName'), t('campaigns.form.kindSlug')].map(l => (
              <div key={l}>
                <p className={label}>{l}</p>
                <Sk className="h-control rounded-lg" />
              </div>
            ))}
          </div>
          {[t('campaigns.form.descriptionOptional'), t('campaigns.form.scenarioTrigger')].map(l => (
            <div key={l}>
              <p className={label}>{l}</p>
              <Sk className="h-control rounded-lg" />
            </div>
          ))}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[t('campaigns.form.delayHours'), t('campaigns.form.discountPercent')].map(l => (
              <div key={l}>
                <p className={label}>{l}</p>
                <Sk className="h-control rounded-lg" />
              </div>
            ))}
          </div>
          {[t('campaigns.form.assignCoupon'), t('campaigns.form.subjectLine'), emailBody].map(l => (
            <div key={l}>
              <p className={label}>{l}</p>
              <Sk className={`rounded-lg ${l === emailBody ? 'h-40' : 'h-control'}`} />
            </div>
          ))}
        </div>
        <EmailPreview title={t('campaigns.form.preview')} />
      </div>
    </div>
  )
}

/** Back link while its label (the campaign) is loading. */
export function BackLoading() {
  return <Sk className="h-3.5 w-28" />
}
