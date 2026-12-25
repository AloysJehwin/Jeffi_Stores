'use client'

import { useTranslations } from 'next-intl'
import { Tag as TagIcon, FileText, ShieldCheck, Send } from 'lucide-react'
import { type DemoStep } from './kit'
import { Cell, Chip, Film, Head, Press, Row, Show, Status, Typed } from './motion-a'

const BRANDS = [
  { name: 'Halo Audio', count: 14, on: true },
  { name: 'Kiln & Co.', count: 9, on: true },
  { name: 'Loomwell', count: 6, on: false },
]

export default function BrandsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'list', label: t('apps.demos.brands.stepList'), icon: TagIcon },
    { id: 'details', label: t('apps.demos.brands.stepDetails'), icon: FileText },
    { id: 'policy', label: t('apps.demos.brands.stepPolicy'), icon: ShieldCheck },
    { id: 'publish', label: t('apps.demos.brands.stepPublish'), icon: Send },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.brands.caption')}>
      {(step, beat) => (
        <>
          {step === 'list' && (
            <>
              <Head title={t('apps.demos.brands.listTitle')} />
              <div className="space-y-2">
                {BRANDS.map((b, i) => (
                  <Show key={b.name} when={beat > i} x={-20} y={0}>
                    <Row
                      title={b.name}
                      sub={t('apps.demos.brands.products', { count: b.count })}
                      right={<Status tone={b.on || beat < 4 ? 'ok' : 'neutral'} label={b.on || beat < 4 ? t('apps.demos.brands.active') : t('apps.demos.brands.inactive')} />}
                    />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.brands.toggleNote')}</p></Show>
            </>
          )}

          {step === 'details' && (
            <>
              <Head title={t('apps.demos.brands.newTitle')} />
              <div className="grid gap-2 sm:grid-cols-2">
                <Cell label={t('apps.demos.brands.name')}><Typed text="Halo Audio" run={beat >= 1} /></Cell>
                <Cell label={t('apps.demos.brands.slug')} hint={t('apps.demos.brands.slugHint')}><Typed text="halo-audio" run={beat >= 2} /></Cell>
                <Cell label={t('apps.demos.brands.website')}><Typed text="haloaudio.example" run={beat >= 3} /></Cell>
                <Cell label={t('apps.demos.brands.logo')}>{beat >= 4 ? 'halo-logo.png' : '—'}</Cell>
              </div>
            </>
          )}

          {step === 'policy' && (
            <>
              <Head title={t('apps.demos.brands.policyTitle')} />
              <div className="grid gap-2 sm:grid-cols-2">
                <Show when={beat >= 1}><Cell label={t('apps.demos.brands.returnDays')}>{t('apps.words.days', { count: 7 })}</Cell></Show>
                <Show when={beat >= 2}><Cell label={t('apps.demos.brands.replacementDays')}>{t('apps.words.days', { count: 10 })}</Cell></Show>
                <Show when={beat >= 3}><Cell label={t('apps.demos.brands.warranty')}>{t('apps.demos.brands.months', { count: 12 })}</Cell></Show>
                <Show when={beat >= 3}><Cell label={t('apps.demos.brands.origin')}>{t('apps.demos.brands.india')}</Cell></Show>
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip tone="warn">{t('apps.demos.brands.priority')}</Chip></Show>
            </>
          )}

          {step === 'publish' && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div className="w-full max-w-sm text-start"><Row title="Halo Audio" sub={beat >= 3 ? t('apps.demos.brands.liveList') : t('apps.demos.brands.notPublished')} right={<Status tone={beat >= 3 ? 'ok' : 'warn'} label={beat >= 3 ? t('apps.words.published') : t('apps.demos.brands.draft')} />} /></div>
              <Show when={beat >= 1}><Press icon={FileText} label={t('apps.demos.brands.saveDraft')} done={beat >= 2} doneLabel={t('apps.demos.brands.draftSaved')} /></Show>
              <Show when={beat >= 3}><Press icon={Send} label={t('apps.demos.brands.publish')} done={beat >= 4} doneLabel={t('apps.words.published')} /></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
