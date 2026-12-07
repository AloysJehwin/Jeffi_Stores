'use client'

import { useTranslations } from 'next-intl'
import { Sparkles, MousePointerClick, Eye, Check } from 'lucide-react'
import { type DemoStep } from './kit'
import { Bar, Cell, Chip, Film, Head, Press, Row, Show, Sparkle, Tick, Tile, Typed, useSample } from './motion-a'

const ITEMS = ['throw', 'tray', 'rug'] as const
const TAGS = ['linen', 'throw', 'livingRoom', 'natural', 'gift'] as const

export default function EnrichmentDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'pick', label: t('apps.demos.enrichment.stepPick'), icon: MousePointerClick },
    { id: 'fill', label: t('apps.demos.enrichment.stepFill'), icon: Sparkles },
    { id: 'review', label: t('apps.demos.enrichment.stepReview'), icon: Eye },
    { id: 'apply', label: t('apps.demos.enrichment.stepApply'), icon: Check },
  ]
  const text = t('apps.demos.enrichment.sampleDescription')
  const seo = `${item('throw')} — Nova Shop`
  return (
    <Film steps={STEPS} beats={[4, 7, 4, 4]} caption={t('apps.demos.enrichment.caption')}>
      {(step, beat) => (
        <>
          {step === 'pick' && (
            <>
              <Head title={t('apps.demos.enrichment.missing')} />
              <div className="space-y-2">
                {ITEMS.map((p, i) => (
                  <Row
                    key={p}
                    lead={<Tile kind={p} />}
                    title={item(p)}
                    sub={
                      <span aria-hidden className="mt-1 block space-y-1">
                        <span className="ecom-shimmer block h-1.5 w-11/12 rounded-full" />
                        <span className="ecom-shimmer block h-1.5 w-2/3 rounded-full" />
                      </span>
                    }
                    right={<Tick on={beat > i} />}
                  />
                ))}
              </div>
              <Show when={beat >= 4} className="mt-4 text-center">
                <Chip tone="rose">{t('apps.words.selected')} · {ITEMS.length}</Chip>
              </Show>
            </>
          )}

          {step === 'fill' && (
            <>
              <Head title={t('apps.demos.enrichment.enriching', { count: ITEMS.length })} right={<Sparkle when={beat >= 6} className="h-6 w-6" />} />
              <Bar pct={Math.min(100, (beat / 6) * 100)} className="mb-3" />
              <div className="relative rounded-3xl org-sand p-3">
                <Sparkle when={beat >= 6} className="absolute -top-0.5 right-0 h-7 w-7" />
                <p className="mb-2 flex min-w-0 items-center gap-2 pr-8 text-sm font-semibold text-foreground"><Tile kind="throw" /><span className="min-w-0 truncate">{item('throw')}</span></p>
                <div className="space-y-2">
                  <Cell label={t('apps.demos.enrichment.description')} wrap><Typed text={text} run={beat >= 1} ms={18} /></Cell>
                  <Show when={beat >= 4}><Cell label={t('apps.words.seoTitle')}><Typed text={seo} run={beat >= 4} /></Cell></Show>
                  <p className="text-[11px] font-medium text-foreground-muted">{t('apps.demos.enrichment.tags')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {TAGS.map((tag, i) => (
                      <Show key={tag} when={beat >= 5} delay={i * 0.09}><Chip tone="warn">{t(`apps.demos.enrichment.tagValues.${tag}`)}</Chip></Show>
                    ))}
                  </div>
                </div>
              </div>
              <Show when={beat >= 7} className="mt-3 hidden flex-wrap gap-1.5 sm:flex">
                {ITEMS.slice(1).map(p => <Chip key={p} tone="ok">✓ {item(p)} · {t('apps.demos.enrichment.written')}</Chip>)}
              </Show>
            </>
          )}

          {step === 'review' && (
            <>
              <Head title={t('apps.demos.enrichment.descriptionOf', { product: item('throw') })} />
              <Show when={beat >= 1} className="rounded-2xl border-2 border-dashed border-border-secondary p-3">
                <Chip>{t('apps.demos.enrichment.before')}</Chip>
                <span aria-hidden className="mt-2 hidden space-y-1.5 sm:block">
                  <span className="block h-2 w-1/2 rounded-full org-sand" />
                  <span className="block h-2 w-1/4 rounded-full org-sand" />
                </span>
              </Show>
              <Show when={beat >= 2} y={20} className="relative mt-3 rounded-2xl border-2 border-border-secondary bg-surface-elevated p-3">
                <Sparkle when={beat >= 3} className="absolute right-2 top-2 h-6 w-6" />
                <Chip tone="ok">{t('apps.demos.enrichment.after')}</Chip>
                <p className="mt-2 text-xs leading-snug text-foreground sm:text-sm">{text}</p>
                <p className="mt-2 truncate text-xs font-semibold org-burgundy-text">{seo}</p>
                <Show when={beat >= 4} className="mt-2 flex flex-wrap gap-1.5">
                  {TAGS.map(tag => <Chip key={tag} tone="warn">{t(`apps.demos.enrichment.tagValues.${tag}`)}</Chip>)}
                  <Chip tone="ok">{t('apps.demos.enrichment.added', { count: TAGS.length })}</Chip>
                </Show>
              </Show>
            </>
          )}

          {step === 'apply' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <span className="relative grid h-20 w-20 place-items-center rounded-full org-rose">
                <Sparkle when={beat >= 1} className="h-10 w-10" />
                <Sparkle when={beat >= 3} className="absolute -right-3 -top-1 h-6 w-6" />
                <Sparkle when={beat >= 4} className="absolute -left-4 bottom-0 h-5 w-5" />
              </span>
              <h3 className="mt-4 font-display text-2xl font-black text-foreground">{t('apps.demos.enrichment.applyTitle')}</h3>
              <p className="mt-2 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.enrichment.applyCopy')}</p>
              <div className="mt-4 max-w-full"><Press icon={Check} label={t('apps.demos.enrichment.applyChanges')} done={beat >= 2} doneLabel={t('apps.demos.enrichment.updated')} /></div>
              <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.demos.enrichment.enriched', { count: ITEMS.length })}</Chip></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
