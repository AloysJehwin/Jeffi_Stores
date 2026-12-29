'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ExternalLink, Image as ImageIcon, LayoutTemplate, Loader2, Store } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import PageHeader from '../../../_components/PageHeader'
import DrawnCheck from '../../DrawnCheck'
import Truncate from '../../Truncate'
import { Segmented } from '../../../../_ui'
import { noteCls, secondaryBtn } from '../../../../onboard/ui'
import type { ClientSite } from '@controller/lib/showcase-builder/site'
import BusinessFields from '../../../../onboard/showcase/_builder/BusinessFields'
import ContentFields from '../../../../onboard/showcase/_builder/ContentFields'
import DesignStep from '../../../../onboard/showcase/_design/DesignStep'
import CustomDesignOffer from '../custom/CustomDesignOffer'
import PublishPanel from '../../../../onboard/showcase/_builder/PublishPanel'
import { detailsProblem } from '../../../../onboard/showcase/_builder/model'
import { useShowcaseDetails } from '../../../../onboard/showcase/_builder/useShowcaseDetails'

// The dashboard's Showcase editor. Design: the signup's design step (designs and colour sets tried on the page, each
// section's versions, the words; "Write it for me" and "Say what to change" from the site's AI budget). Details and
// Content: the same fields as the signup, saved to the site as they change. Publish puts design changes live.

type Tab = 'design' | 'details' | 'content'

const EASE = [0.2, 0.7, 0.2, 1] as const

export default function ShowcaseEditor({ owner, initialSite, siteUrl }: { owner: { email: string }; initialSite: ClientSite; siteUrl: string }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const reduce = useReducedMotion()
  const d = useShowcaseDetails(initialSite, owner.email)
  const [tab, setTab] = useState<Tab>('design')
  // Whether the worn design shows a section; null until the design step says (or while it wears an older page).
  const [designReady, setDesignReady] = useState<boolean | null>(null)
  const site = d.site ?? initialSite
  const problem = detailsProblem(d.form, d.slug.state === 'ok')
  const ready = designReady ?? site.hasPage
  const live = site.status !== 'draft'

  return (
    <>
      <PageHeader
        eyebrow={t('shared.serviceName.showcase')}
        title={t('showcase.edit.title')}
        description={live ? t('showcase.edit.descriptionLive') : t('showcase.edit.descriptionDraft')}
        actions={
          live && (
            <a href={siteUrl} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} max-w-full`}>
              <Truncate>{t('showcase.actions.openSite')}</Truncate> <ExternalLink className="h-4 w-4 shrink-0" />
            </a>
          )
        }
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab>
          ariaLabel={t('showcase.edit.tabsAria')}
          value={tab}
          onChange={setTab}
          wrap="fill"
          options={[
            { value: 'design', label: t('showcase.edit.design'), icon: LayoutTemplate },
            { value: 'details', label: t('showcase.details'), icon: Store },
            { value: 'content', label: t('showcase.edit.content'), icon: ImageIcon },
          ]}
        />
        <span className="inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 text-xs text-foreground-muted" aria-live="polite">
          {d.saveError && d.saveError.field !== 'slug' ? (
            <span className="org-burgundy-text min-w-0 break-words">{d.saveError.error}</span>
          ) : d.saving ? (
            <>
              <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin" /> {t('showcase.saving')}
            </>
          ) : d.dirty ? (
            <>
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--org-gold)' }} /> {t('showcase.edit.unsaved')}
            </>
          ) : (
            <>
              <motion.span
                aria-hidden
                className="org-sage org-sage-text inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                initial={reduce ? false : { scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 18 }}
              >
                <DrawnCheck className="h-3 w-3" delay={0.1} />
              </motion.span>
              {t('showcase.edit.allSaved')}
            </>
          )}
        </span>
      </div>

      <div className="space-y-4">
        {/* The design step stays mounted while the owner edits details, so its tab and preview keep their place; it
            reads the page again when it is shown after a save. */}
        <motion.div hidden={tab !== 'design'} className="space-y-4" initial={false} animate={{ opacity: tab === 'design' ? 1 : 0 }} transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}>
          <DesignStep onReady={setDesignReady} onSiteChanged={() => void d.refresh(true)} active={tab === 'design'} saved={d.saved}>
            <CustomDesignOffer siteId={site.id} />
          </DesignStep>
          <PublishPanel
            site={site}
            ready={ready}
            blocker={problem ? t(problem) : null}
            siteUrl={siteUrl}
            price={null}
            onPublished={p => {
              d.setSite(p.site)
              showToast(p.first ? t('showcase.edit.liveToast') : t('showcase.edit.changesToast'), 'success')
            }}
          />
        </motion.div>
        <div hidden={tab === 'design'}>
          <AnimatePresence mode="wait">
            {tab !== 'design' && (
              <motion.div
                key={tab}
                className="space-y-4"
                initial={reduce ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.4, ease: EASE } }}
                exit={{ opacity: 0, y: -8, transition: { duration: reduce ? 0 : 0.15 } }}
              >
                {tab === 'details' ? (
                  <>
                    {problem && <p className={`${noteCls} org-peach text-foreground`}>{t(problem)}</p>}
                    <BusinessFields form={d.form} setForm={d.setForm} slug={d.slug} slugLocked={live} slugTouched onSlugTouched={() => {}} siteId={site.id} />
                  </>
                ) : (
                  <ContentFields form={d.form} setForm={d.setForm} siteId={site.id} />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </>
  )
}
