'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Sparkles, MousePointerClick, Eye, Check } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Panel, Btn, Table, Tag, Done, type DemoStep } from './kit'

const ITEMS = ['Linen throw', 'Oak tray', 'Jute rug']

export default function EnrichmentDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'pick', label: t('apps.demos.enrichment.stepPick'), icon: MousePointerClick },
    { id: 'fill', label: t('apps.demos.enrichment.stepFill'), icon: Sparkles },
    { id: 'review', label: t('apps.demos.enrichment.stepReview'), icon: Eye },
    { id: 'apply', label: t('apps.demos.enrichment.stepApply'), icon: Check },
  ]
  const s = useSteps(STEPS)
  const [picked, setPicked] = useState<string[]>([ITEMS[0]])
  const [applied, setApplied] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.enrichment.caption')}>
      {s.step === 'pick' && (
        <Panel title={t('apps.demos.enrichment.missing')}>
          <ul className="space-y-2">{ITEMS.map(p => { const on = picked.includes(p); return <li key={p} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-elevated px-3 py-3 sm:px-4"><span className="min-w-0 text-sm font-medium">{p}</span><Btn tone={on ? 'sand' : 'solid'} onClick={() => setPicked(a => on ? a.filter(x => x !== p) : [...a, p])}>{on ? t('apps.words.selected') : t('apps.demos.enrichment.select')}</Btn></li> })}</ul>
        </Panel>
      )}
      {s.step === 'fill' && (
        <Panel title={t('apps.demos.enrichment.enriching', { count: picked.length })}>
          <Table cols={[t('apps.words.product'), t('apps.demos.enrichment.description'), 'SEO', t('apps.demos.enrichment.tags')]} rows={picked.map(p => [p, <Tag key="d" tone="ok">{t('apps.demos.enrichment.written')}</Tag>, <Tag key="s" tone="ok">{t('apps.kit.done')}</Tag>, <Tag key="t" tone="ok">{t('apps.demos.enrichment.added', { count: 6 })}</Tag>])} />
        </Panel>
      )}
      {s.step === 'review' && (
        <div className="h-full max-w-xl space-y-3">
          <Field label={t('apps.demos.enrichment.descriptionOf', { product: 'Linen throw' })} value={t('apps.demos.enrichment.sampleDescription')} />
          <Field label={t('apps.words.seoTitle')} value="Linen Throw — Nova Shop" hint="24" />
          <Field label={t('apps.demos.enrichment.tags')} value="linen · throw · living room · natural · gift" />
        </div>
      )}
      {s.step === 'apply' && (
        <Done icon={Check} title={t('apps.demos.enrichment.applyTitle')} copy={t('apps.demos.enrichment.applyCopy')} done={applied} onAction={() => setApplied(true)} actionLabel={t('apps.demos.enrichment.applyChanges')} doneLabel={t('apps.demos.enrichment.updated')} action={<Tag tone="ok">{t('apps.demos.enrichment.enriched', { count: picked.length })}</Tag>} />
      )}
    </AppDemoShell>
  )
}
