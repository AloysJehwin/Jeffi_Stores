import { getTranslations } from 'next-intl/server'
import { PageHeader } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import { queryOne } from '@/lib/shared/db'
import { getHost } from '@/lib/tenancy/get-host'
import { getHomepagePlan } from '@/lib/catalog/homepage-plan'
import { loadHeroData, loadSectionOptions } from '@/lib/catalog/homepage-editor-options'
import { listCustomPages, listSiteDrafts, siteBuilderEnabled, siteEditorEnabled } from '@/lib/site/store'
import { getOnboardingBuild } from '@/lib/site/onboarding-build'
import SiteBuilderEditor from '@/components/admin/site-builder/SiteBuilderEditor'
import SiteBuilderSwitch from '@/components/admin/site-builder/SiteBuilderSwitch'
import { storeHasApp } from '@/lib/site/app-surface'
import SiteBuilderTabs, { MakeLiveAction } from '@/components/admin/site-builder/SiteBuilderTabs'
import AdminThemeToggle from '@/components/admin/site-builder/AdminThemeToggle'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import SiteTranslationsCard from '@/components/admin/translations/SiteTranslationsCard'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function SiteBuilderPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const t = await getTranslations('admin.core')
  const params = await searchParams
  const host = await getHost()
  const [live, started, drafts, hero, plan, customPages, aiBuild, visual, hasApp] = await Promise.all([
    siteBuilderEnabled(),
    queryOne<{ n: string }>(`SELECT count(*) AS n FROM site_pages`).then(r => Number(r?.n ?? 0) > 0).catch(() => false),
    listSiteDrafts(),
    loadHeroData(),
    getHomepagePlan(),
    listCustomPages(),
    getOnboardingBuild(),
    siteEditorEnabled(),
    storeHasApp(),
  ])
  const options = started ? await loadSectionOptions(hero.categoryOptions, hero.brandOptions) : null

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader
        title={t('siteBuilder.title')}
        description={t('siteBuilder.description')}
        actions={<MakeLiveAction live={live ? 'site' : 'homepage'} siteStarted={started} />}
      />
      <div data-tour="siteBuilder.tabs">
        <SiteBuilderTabs active="site" live={live ? 'site' : 'homepage'} siteHref={ap('/admin/settings/site-builder', host)} homepageHref={ap('/admin/settings/homepage', host)} siteStarted={started} />
      </div>
      <RecordTabs translations={started && <SiteTranslationsCard scope="pages" />}>
        {started && (
          <div className="rounded-xl border border-border-default bg-surface-elevated px-4 py-3">
            <AdminThemeToggle
              label={t('siteBuilder.adminTheme.pageLabel')}
              hint={live ? t('siteBuilder.adminTheme.hintLive') : t('siteBuilder.adminTheme.hintNotLive')}
            />
          </div>
        )}
        {aiBuild && (
          <div className="rounded-xl border border-accent-500/40 bg-surface-elevated px-4 py-3 text-sm">
            {aiBuild.status === 'done' && (
              <>
                <p className="font-semibold text-foreground">{t('siteBuilder.aiBuild.doneTitle')}</p>
                <p className="text-foreground-secondary mt-0.5">
                  {aiBuild.pictures
                    ? t('siteBuilder.aiBuild.doneWithPictures', { style: aiBuild.style ?? '', pages: aiBuild.pages ?? '', pictures: aiBuild.pictures })
                    : t('siteBuilder.aiBuild.done', { style: aiBuild.style ?? '', pages: aiBuild.pages ?? '' })}
                </p>
              </>
            )}
            {aiBuild.status === 'running' && <p className="text-foreground-secondary">{t('siteBuilder.aiBuild.running', { step: aiBuild.step ?? t('siteBuilder.aiBuild.working') })}</p>}
            {aiBuild.status === 'failed' && <p className="text-foreground-secondary">{t('siteBuilder.aiBuild.failed')}</p>}
          </div>
        )}
        {started && !live && (
          <p className="text-sm text-foreground-muted">{t('siteBuilder.customersSeeBlocks')}</p>
        )}
        {started && options ? (
          <SiteBuilderEditor
            options={options}
            planTypes={plan.types}
            business={plan.business}
            initialDraftId={params.draft && /^[0-9a-f-]{36}$/.test(params.draft) ? params.draft : null}
            live={live}
            customPages={customPages}
            drafts={drafts}
            visual={visual}
            hasApp={hasApp}
          />
        ) : (
          <SiteBuilderSwitch target="site" live={false} setup />
        )}
      </RecordTabs>
    </div>
  )
}
