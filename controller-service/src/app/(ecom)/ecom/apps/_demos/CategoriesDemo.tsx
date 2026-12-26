'use client'

import { useTranslations } from 'next-intl'
import { Folder, FolderTree, FolderPlus, Link2, Store, Plus } from 'lucide-react'
import clsx from 'clsx'
import { type DemoStep } from './kit'
import { Art, Cell, Chip, Film, Head, Press, Row, Show, Status, Thread, Tile, Typed, useSample } from './motion-a'

const ROOTS = ['audio', 'lighting', 'textiles'] as const
const SUBS = ['headphones', 'speakers', 'earbuds'] as const
const PRODUCTS = ['headphones', 'monitors', 'earbuds', 'lamp'] as const

export default function CategoriesDemo() {
  const t = useTranslations('controller.ecom')
  const { item, cat } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.categories.stepCreate'), icon: FolderPlus },
    { id: 'nest', label: t('apps.demos.categories.stepNest'), icon: FolderTree },
    { id: 'assign', label: t('apps.demos.categories.stepAssign'), icon: Link2 },
    { id: 'live', label: t('apps.demos.categories.stepNav'), icon: Store },
  ]
  return (
    <Film steps={STEPS} beats={[5, 5, 4, 5]} caption={step => (step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.categories.caption'))}>
      {(step, beat) => (
        <>
          {step === 'create' && (
            <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-[minmax(0,1fr)_14rem] sm:gap-5">
              <div className="space-y-2">
                <Cell label={t('apps.demos.categories.categoryName')}><Typed text={cat('audio')} run={beat >= 1} ms={80} /></Cell>
                <Show when={beat >= 2}><Cell label={t('apps.demos.categories.slug')} hint={t('apps.words.auto')}><Typed text="/audio" run={beat >= 2} ms={60} /></Cell></Show>
                <Show when={beat >= 3}><Cell label={t('apps.demos.categories.brand')}>Nova Originals</Cell></Show>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-elevated px-3 py-2.5">
                  <span className="min-w-0 text-xs font-medium text-foreground-secondary">{t('apps.demos.categories.visible')}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {beat >= 4 && <span className="text-xs font-semibold org-sage-text">{t('apps.demos.categories.yes')}</span>}
                    <span aria-hidden className={clsx('flex h-6 w-11 rounded-full p-0.5 transition-colors duration-300', beat >= 4 ? 'org-burgundy-bg' : 'org-sand')}>
                      <span className={clsx('h-5 w-5 rounded-full bg-surface-elevated shadow transition-transform duration-300', beat >= 4 && 'translate-x-5 rtl:-translate-x-5')} />
                    </span>
                  </span>
                </div>
              </div>
              <Show when={beat >= 5} className="grid place-items-center content-center rounded-3xl org-rose p-4 text-center">
                <Folder className="h-8 w-8 org-burgundy-text sm:h-14 sm:w-14" />
                <p className="mt-1 font-display text-lg font-black text-foreground">{cat('audio')}</p>
                <p className="font-mono text-xs text-foreground-secondary">/audio</p>
              </Show>
            </div>
          )}

          {step === 'nest' && (
            <>
              <Head title={t('apps.demos.categories.tree')} right={<Press icon={Plus} label={t('apps.demos.categories.addSub')} tick={Math.min(beat, 3)} />} />
              <ul className="space-y-2">
                {ROOTS.map((root, i) => (
                  <li key={root}>
                    <Show when={i === 0 || beat >= 3 + i} className="rounded-2xl org-sand p-2.5">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground"><Folder className="h-4 w-4 shrink-0 org-burgundy-text" /><span className="min-w-0 truncate">{cat(root)}</span></span>
                      {i === 0 && (
                        <div className="relative ms-2 mt-2 ps-4">
                          <Thread axis="y" to={Math.min(beat, 3) / 3} color="var(--org-gold)" className="absolute bottom-2 start-0 top-0 w-0.5" />
                          <ul className="space-y-1.5">
                            {SUBS.map((sub, j) => (
                              <li key={sub}>
                                <Show when={beat > j} x={-14} y={0} className="rounded-xl bg-surface-elevated px-3 py-1.5 text-sm text-foreground">{cat(sub)}</Show>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </Show>
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === 'assign' && (
            <>
              <Head title={t('apps.demos.categories.assignTo', { path: `${cat('audio')} › ${cat('headphones')}` })} />
              <div className="space-y-2">
                {PRODUCTS.map((p, i) => {
                  const on = p !== 'lamp' && beat > i
                  return (
                    <Row key={p} lead={<Tile kind={p} />} title={item(p)} right={<Status tone={on ? 'ok' : 'neutral'} label={on ? t('apps.demos.categories.assigned') : t('apps.demos.categories.assign')} />} />
                  )
                })}
              </div>
            </>
          )}

          {step === 'live' && (
            <>
              <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border-default text-sm font-semibold">
                {ROOTS.map((root, i) => (
                  <span key={root} className={clsx('relative pb-2', i === 0 && beat >= 1 ? 'ecom-accent-text' : 'text-foreground-secondary')}>
                    {cat(root)}
                    {i === 0 && <Thread to={beat >= 1 ? 1 : 0} className="absolute inset-x-0 -bottom-px h-0.5" />}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SUBS.map((sub, i) => (
                  <Show key={sub} when={beat >= 2} delay={i * 0.08}><Chip tone="warn">{cat(sub)}</Chip></Show>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
                {PRODUCTS.slice(0, 3).map((p, i) => (
                  <Show key={p} when={beat >= 3 + i} y={18} className="min-w-0 rounded-2xl org-sand p-2 sm:p-3">
                    <div className="mb-2 grid aspect-square place-items-center rounded-xl org-rose"><Art kind={p} className="h-3/4 w-3/4" /></div>
                    <p className="line-clamp-2 break-words text-xs font-medium leading-snug text-foreground">{item(p)}</p>
                  </Show>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Film>
  )
}
