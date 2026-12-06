'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FolderTree, FolderPlus, Link2, Store, Plus } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Panel, Btn, Tag, type DemoStep } from './kit'

const TREE = ['Audio', 'Lighting', 'Textiles']
const SUBS = ['Headphones', 'Speakers', 'Earbuds']
const PRODUCTS = ['Wireless Headphones', 'Studio Monitors', 'Travel Earbuds', 'Brass Lamp']

export default function CategoriesDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.categories.stepCreate'), icon: FolderPlus },
    { id: 'nest', label: t('apps.demos.categories.stepNest'), icon: FolderTree },
    { id: 'assign', label: t('apps.demos.categories.stepAssign'), icon: Link2 },
    { id: 'live', label: t('apps.demos.categories.stepNav'), icon: Store },
  ]
  const s = useSteps(STEPS)
  const [subs, setSubs] = useState(1)
  const [assigned, setAssigned] = useState<string[]>([])
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.categories.caption')}>
      {s.step === 'create' && (
        <div className="h-full max-w-md space-y-3">
          <Field label={t('apps.demos.categories.categoryName')} value="Audio" />
          <Field label={t('apps.demos.categories.slug')} value="/audio" hint={t('apps.words.auto')} />
          <Field label={t('apps.demos.categories.brand')} value="Nova Originals" />
          <Field label={t('apps.demos.categories.visible')} value={<Tag tone="ok">{t('apps.demos.categories.yes')}</Tag>} />
        </div>
      )}
      {s.step === 'nest' && (
        <Panel title={t('apps.demos.categories.tree')} action={<Btn onClick={() => setSubs(n => Math.min(3, n + 1))} disabled={subs >= 3}><Plus className="w-3.5 h-3.5" /> {t('apps.demos.categories.addSub')}</Btn>}>
          <ul className="space-y-2">
            {TREE.map((c, i) => (
              <li key={c} className="rounded-2xl org-sand p-3">
                <span className="font-semibold text-foreground">{c}</span>
                {i === 0 && <ul className="mt-2 ml-5 space-y-1">{SUBS.slice(0, subs).map(x => <li key={x} className="text-sm text-foreground-secondary">↳ {x}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {s.step === 'assign' && (
        <Panel title={t('apps.demos.categories.assignTo', { path: 'Audio › Headphones' })}>
          <ul className="space-y-2">
            {PRODUCTS.map(p => {
              const on = assigned.includes(p)
              return (
                <li key={p} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-elevated px-3 py-3 sm:px-4">
                  <span className="min-w-0 text-sm font-medium text-foreground">{p}</span>
                  <Btn tone={on ? 'sand' : 'solid'} onClick={() => setAssigned(a => (on ? a.filter(x => x !== p) : [...a, p]))}>{on ? t('apps.demos.categories.assigned') : t('apps.demos.categories.assign')}</Btn>
                </li>
              )
            })}
          </ul>
        </Panel>
      )}
      {s.step === 'live' && (
        <div className="h-full flex flex-col">
          <div className="flex flex-wrap gap-x-4 gap-y-2 sm:flex-nowrap sm:gap-6 border-b border-border-default pb-3 text-sm font-semibold">
            {TREE.map((c, i) => <span key={c} className={i === 0 ? 'ecom-accent-text' : 'text-foreground-secondary'}>{c}</span>)}
          </div>
          <div className="mt-4 flex flex-wrap gap-2 sm:flex-nowrap">{SUBS.slice(0, subs).map(x => <Tag key={x} tone="warn">{x}</Tag>)}</div>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(assigned.length ? assigned : PRODUCTS.slice(0, 2)).map(p => (
              <div key={p} className="rounded-2xl org-sand p-3"><div className="aspect-square rounded-xl org-peach mb-2" /><p className="text-xs font-medium text-foreground break-words sm:truncate">{p}</p></div>
            ))}
          </div>
        </div>
      )}
    </AppDemoShell>
  )
}
