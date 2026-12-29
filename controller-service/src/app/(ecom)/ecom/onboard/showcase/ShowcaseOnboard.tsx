'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, ExternalLink, Loader2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import OnboardShell from '../OnboardShell'
import PageHeader from '../../dashboard/_components/PageHeader'
import { errorCls, ghostBtn, noteCls, primaryBtn } from '../ui'
import { StepSlide } from '../fx'
import { DrawCheck, DrawZari } from '../success/Celebration'
import type { RailStep } from '../steps'
import { SHOWCASE_HOST_PREFIX } from '@/lib/showcase/types'
import type { ClientSite } from '@controller/lib/showcase-builder/site'
import BusinessFields from './_builder/BusinessFields'
import ContentFields from './_builder/ContentFields'
import DesignStep from './_design/DesignStep'
import CustomDesignOffer from '../../dashboard/showcase/[siteId]/custom/CustomDesignOffer'
import PublishPanel, { type Published } from './_builder/PublishPanel'
import { detailsProblem } from './_builder/model'
import { useShowcaseDetails } from './_builder/useShowcaseDetails'

// The Showcase signup: Details (the business, how people reach it, what the page shows), then the site (a ready-made
// design worn at once over those details, changed in the design step) and Publish. Everything autosaves to the draft
// site and its studio session, so the owner can leave and come back to the same place. A new site's id goes into the
// URL (?site=) the moment its draft is saved: the design step's calls read it from there.

function putSiteInUrl(site: ClientSite) {
  const url = new URL(window.location.href)
  url.searchParams.set('site', site.id)
  url.searchParams.delete('new')
  window.history.replaceState(null, '', url)
}

const publishedLink = (href: string, children: ReactNode) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="break-all font-mono font-semibold text-white underline">
    {children}
  </a>
)

const bandBtn = 'ecom-focus inline-flex min-h-11 max-md:min-h-control items-center justify-center rounded-full border border-[var(--org-gold)] px-6 py-2.5 max-md:py-1.5 text-center text-sm font-semibold text-[var(--org-band-text)]'

export default function ShowcaseOnboard({
  owner,
  initialSite,
  siteUrl,
  price,
}: {
  owner: { email: string; name: string | null }
  initialSite: ClientSite | null
  /** Where the site opens once published (null until it has an address). */
  siteUrl: string | null
  /** What a month costs after the free days, in the currency of the workspace that pays. */
  price: string
}) {
  const t = useTranslations('controller.ecom')
  const steps: RailStep[] = [
    { label: t('showcase.details'), icon: 'workspace', desc: t('showcase.yourBusiness') },
    { label: t('showcase.yourSite'), icon: 'site', desc: t('showcase.onboard.designedLive') },
  ]
  const { showToast } = useToast()
  const router = useRouter()
  const d = useShowcaseDetails(initialSite, owner.email, putSiteInUrl)
  const slugOk = d.slug.state === 'ok'
  const problemKey = detailsProblem(d.form, slugOk)
  const problem = problemKey ? t(problemKey) : null
  const [step, setStep] = useState(() => (initialSite && !detailsProblem(d.form, true) ? 1 : 0))
  const [slugTouched, setSlugTouched] = useState(!!initialSite)
  const [continuing, setContinuing] = useState(false)
  // Whether the worn design shows a section; null until the design step says (or while it wears an older page).
  const [designReady, setDesignReady] = useState<boolean | null>(null)
  const [published, setPublished] = useState<Published | null>(null)
  const top = useRef<HTMLDivElement>(null)

  // Braces: scrollIntoView returns a Promise in newer browsers, and an effect may only return a clean-up.
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' })
  }, [step, published])

  // The publish panel names the month of the workspace that pays, and the site's address: both follow the details saved
  // since the page was read (the draft itself, another business name).
  function openStep(i: number) {
    if (i === 1 && step !== 1) router.refresh()
    setStep(i)
  }

  async function next() {
    if (problem) return showToast(problem, 'error')
    setContinuing(true)
    const ok = await d.saveNow()
    setContinuing(false)
    if (!ok) return showToast(d.saveError?.error ?? t('showcase.onboard.saveFailed'), 'error')
    openStep(1)
  }

  const ready = designReady ?? !!d.site?.hasPage
  const host = d.form.slug ? `${SHOWCASE_HOST_PREFIX}${d.form.slug}.jeffistores.in` : t('showcase.yourShowcase')
  const site = d.site

  return (
    <OnboardShell
      owner={owner}
      heading={d.form.business.name.trim() || t('showcase.yourShowcase')}
      subheading={host}
      steps={steps}
      current={published ? steps.length : step}
      groupTitle={t('shared.serviceName.showcase')}
      onSelect={openStep}
      saving={d.saving}
    >
      <div ref={top} className="w-full min-w-0 scroll-mt-24">
        <StepSlide index={published ? steps.length : step}>
          {published ? (
            <section className="org-band-burgundy relative mx-auto max-w-2xl overflow-hidden rounded-[2rem] px-5 max-md:px-4 py-12 text-center sm:px-10">
              <DrawZari className="absolute inset-x-6 top-4" />
              <DrawZari className="absolute inset-x-6 bottom-4" delay={0.3} from="right" />
              <div className="flex flex-col items-center">
                <DrawCheck />
                <h1 className="mt-4 max-w-full break-words font-display text-3xl font-black text-[var(--org-band-text)]">{published.first ? t('showcase.site.nowLive') : t('showcase.onboard.changesLive')}</h1>
                <p className="mt-2 max-w-full break-words text-sm">
                  {published.first ? (
                    t.rich('showcase.onboard.shareIt', { url: published.url.replace(/^https?:\/\//, ''), site: chunks => publishedLink(published.url, chunks) })
                  ) : (
                    <>{publishedLink(published.url, published.url.replace(/^https?:\/\//, ''))}.</>
                  )}
                </p>
                <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row">
                  <a href={published.url} target="_blank" rel="noopener noreferrer" className="ecom-sheen ecom-focus inline-flex min-h-11 max-md:min-h-control items-center justify-center gap-2 rounded-full bg-[var(--org-gold)] px-6 py-2.5 max-md:py-2 text-center text-sm font-bold text-[var(--org-band)]">
                    {t('showcase.onboard.openYourSite')} <ExternalLink className="h-4 w-4" />
                  </a>
                  {published.site.tenantId ? (
                    <a href={`/dashboard/showcase/${published.site.id}/edit`} className={bandBtn}>
                      {t('showcase.onboard.toDashboard')}
                    </a>
                  ) : (
                    <button type="button" onClick={() => setPublished(null)} className={bandBtn}>
                      {t('showcase.onboard.keepEditing')}
                    </button>
                  )}
              </div>
              </div>
            </section>
          ) : step === 0 ? (
            // The scroll margin keeps a focused field clear of the sticky bar below.
            <div className="[&_input]:scroll-mb-28 [&_textarea]:scroll-mb-28">
              <PageHeader eyebrow={t('shared.serviceName.showcase')} title={t('showcase.yourBusiness')} description={t('showcase.onboard.businessBlurb')} />
              <BusinessFields form={d.form} setForm={d.setForm} slug={d.slug} slugLocked={!!site && site.status !== 'draft'} slugTouched={slugTouched} onSlugTouched={() => setSlugTouched(true)} siteId={site?.id ?? null} />
              <h2 className="mb-1 mt-10 font-display text-xl font-black text-foreground">{t('showcase.onboard.pageShows')}</h2>
              <p className="mb-4 text-sm text-foreground-secondary">{t('showcase.onboard.optionalNote')}</p>
              <ContentFields form={d.form} setForm={d.setForm} siteId={site?.id ?? null} />
              <div className="sticky bottom-0 z-10 -mx-1 mt-6 flex items-center justify-between gap-3 border-t border-border-default bg-surface px-1 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pt-4 sm:pb-4">
                <p className="line-clamp-3 min-w-0 flex-1 break-words text-xs text-foreground-muted" aria-live="polite">
                  {d.saveError && d.saveError.field !== 'slug' ? <span className={errorCls}>{d.saveError.error}</span> : d.saving ? t('showcase.saving') : site ? t('showcase.onboard.saved') : problem ?? ''}
                </p>
                <button type="button" onClick={next} disabled={continuing} className={`${primaryBtn} shrink-0`}>
                  {continuing ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t('showcase.onboard.continue')} <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
              <PageHeader eyebrow={t('shared.serviceName.showcase')} title={t('showcase.yourSite')} description={t('showcase.onboard.siteBlurb')} />
              <div className="space-y-4">
                <DesignStep onReady={setDesignReady} onSiteChanged={() => void d.refresh(true)}>
                  <CustomDesignOffer siteId={site?.id} />
                </DesignStep>
                <PublishPanel site={site} ready={ready} blocker={problem} siteUrl={siteUrl} price={price} onPublished={p => setPublished(p)} />
                {problem && <p className={`${noteCls} org-peach break-words text-foreground motion-safe:animate-fade-in`}>{problem} {t('showcase.onboard.backToDetails')}</p>}
              </div>
              <div className="mt-6">
                <button type="button" onClick={() => setStep(0)} className={ghostBtn}>
                  <ArrowLeft className="h-4 w-4" /> {t('showcase.details')}
                </button>
              </div>
            </>
          )}
        </StepSlide>
      </div>
    </OnboardShell>
  )
}
