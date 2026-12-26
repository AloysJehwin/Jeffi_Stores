'use client'

import { useEffect, useRef, useState } from 'react'
import Link from '../EcomLink'
import clsx from 'clsx'
import { motion, useReducedMotion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { APP_COUNT, APP_GROUPS, appKey } from '@controller/app/(ecom)/ecom/apps'
import { Stagger, StaggerItem } from '@controller/app/(ecom)/ecom/_ui/motion'
import { Medallion, PlanTag, GROUP_TONE } from './AppIcon'

// i18n-keys: controller.ecom.apps.groups.*
// i18n-keys: controller.ecom.apps.groupIntro.*
// i18n-keys: controller.ecom.apps.items.*

const EASE = [0.2, 0.7, 0.2, 1] as const

/** Widens a card or two so no group leaves a gap in its last row. */
const span = (i: number, n: number) => {
  const wide = (n % 3 === 2 && i === 0) || (n % 3 === 1 && (i === 0 || i === n - 1))
  return clsx(n % 2 === 1 && i === 0 && 'sm:col-span-2', wide ? 'lg:col-span-2' : 'lg:col-span-1')
}

/** The sticky group filter and the group sections under it. */
export default function AppsExplorer({ tags }: { tags: Record<string, string> }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const [group, setGroup] = useState('all')
  const [touched, setTouched] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const chips = [
    { id: 'all', label: t('apps.index.all'), count: APP_COUNT },
    ...APP_GROUPS.map(g => ({ id: g.group, label: t(`apps.groups.${g.group}`), count: g.apps.length })),
  ]
  const shown = group === 'all' ? APP_GROUPS : APP_GROUPS.filter(g => g.group === group)

  const pick = (id: string) => {
    setGroup(id)
    setTouched(true)
    const box = list.current
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  useEffect(() => {
    const box = track.current
    const chip = box?.querySelector<HTMLElement>(`[data-chip="${group}"]`)
    if (box && chip) box.scrollTo?.({ left: chip.offsetLeft - (box.clientWidth - chip.clientWidth) / 2, behavior: 'smooth' })
  }, [group])

  return (
    <>
      <motion.div layoutRoot className="sticky top-14 z-30 bg-surface">
        <div className="px-4 sm:px-6 lg:px-12 py-2 sm:py-3">
          <div ref={track} role="group" aria-label={t('apps.index.filterAria')} className="ecom-scroll-x relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-full org-sand p-1">
            {chips.map(c => {
              const on = c.id === group
              return (
                <button
                  key={c.id}
                  data-chip={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(c.id)}
                  className={clsx('relative inline-flex min-h-control md:min-h-10 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors', on ? 'text-white' : 'text-foreground-secondary hover:text-foreground')}
                >
                  {on && <motion.span aria-hidden layoutId="apps-filter" className="absolute inset-0 rounded-full org-burgundy-bg" transition={{ duration: reduce ? 0 : 0.4, ease: EASE }} />}
                  <span className="relative z-10 min-w-0 truncate" title={c.label}>{c.label}</span>
                  <span className={clsx('relative z-10 shrink-0 text-xs font-medium tabular-nums', on ? 'opacity-75' : 'text-foreground-muted')}>{c.count}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div aria-hidden className="ecom-zari" />
      </motion.div>

      <div ref={list} className="scroll-mt-32 px-4 sm:px-6 lg:px-12 py-8 sm:py-12">
        <motion.div key={group} initial={touched && !reduce ? { opacity: 0, y: 12 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }} className="space-y-12 sm:space-y-16">
          {shown.map(g => (
            <section key={g.group} id={g.group} className="scroll-mt-36">
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div className="min-w-0">
                  <h2 className="break-words font-display font-black text-3xl sm:text-4xl tracking-tight text-foreground">{t(`apps.groups.${g.group}`)}</h2>
                  <p className="mt-2 max-w-2xl break-words text-foreground-secondary">{t(`apps.groupIntro.${g.group}`)}</p>
                </div>
                <span className="text-sm text-foreground-muted">{t('apps.appCount', { count: g.apps.length })}</span>
              </div>
              <Stagger as="ul" className="mt-5 sm:mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {g.apps.map((a, i) => (
                  <StaggerItem as="li" key={a.slug} className={span(i, g.apps.length)}>
                    <Link href={`/apps/${a.slug}`} className="ecom-lift group relative flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-border-default bg-surface-elevated p-5 sm:p-6">
                      <span aria-hidden className="ecom-zari absolute inset-x-0 top-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                      <span className="flex items-start justify-between gap-3">
                        <Medallion name={a.icon} tone={GROUP_TONE[g.group]} />
                        {tags[a.slug] && <PlanTag label={tags[a.slug]} />}
                      </span>
                      <span className="mt-4 break-words font-display font-black text-xl text-foreground">{t(`apps.items.${appKey(a.slug)}.name`)}</span>
                      <span className="mt-1.5 break-words text-sm text-foreground-secondary">{t(`apps.items.${appKey(a.slug)}.blurb`)}</span>
                      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold ecom-accent-text">
                        {t('apps.index.openWalkthrough')}
                        <ArrowRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1 rtl:group-hover:translate-x-1" />
                      </span>
                    </Link>
                  </StaggerItem>
                ))}
              </Stagger>
            </section>
          ))}
        </motion.div>
      </div>
    </>
  )
}
