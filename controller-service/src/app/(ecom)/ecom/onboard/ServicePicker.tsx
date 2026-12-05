'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import { Store, MessageSquare, FileText, PanelsTopLeft } from 'lucide-react'
import { SHOWCASE_OFFER } from '@/lib/showcase/offer'
import { ChoiceCards } from '../_ui'
import PageHeader from '../dashboard/_components/PageHeader'
import { primaryBtn } from './ui'

export type ServiceChoice = 'store' | 'messaging' | 'documents' | 'showcase'

// i18n-keys: controller.ecom.onboard.picker.options.*
const OPTIONS: { id: ServiceChoice; icon: typeof Store; payg?: boolean }[] = [
  { id: 'store', icon: Store },
  { id: 'showcase', icon: PanelsTopLeft },
  { id: 'messaging', icon: MessageSquare, payg: true },
  { id: 'documents', icon: FileText, payg: true },
]

// Showcase has its own signup (/onboard/showcase), so it is picked on its own; the others can be added later.
function pick(prev: ServiceChoice[], next: ServiceChoice[]): ServiceChoice[] {
  const added = next.filter(x => !prev.includes(x))
  if (added.includes('showcase')) return ['showcase']
  return added.length ? next.filter(x => x !== 'showcase') : next
}

export default function ServicePicker({ initial = [], onContinue }: { initial?: ServiceChoice[]; onContinue: (choice: ServiceChoice[]) => void }) {
  const [picked, setPickedRaw] = useState<ServiceChoice[]>(initial)
  const setPicked = (next: ServiceChoice[]) => setPickedRaw(prev => pick(prev, next))
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const tagOf = (o: (typeof OPTIONS)[number]) => {
    if (o.payg) return t('onboard.picker.payAsYouGo')
    if (o.id === 'showcase') return t('onboard.picker.options.showcase.tag', { count: SHOWCASE_OFFER.freeDays, amount: formatMoney(SHOWCASE_OFFER.priceInr, { fractionDigits: 0 }) })
    return t('onboard.picker.options.store.tag')
  }
  return (
    <div className="w-full">
      <PageHeader eyebrow={t('onboard.entry.getStarted')} title={t('onboard.picker.title')} description={t('onboard.picker.description')} />
      <ChoiceCards multiple ariaLabel={t('onboard.picker.servicesAria')} className="gap-4" columns="grid-cols-1 md:grid-cols-2" cardClassName="rounded-2xl p-5 sm:p-6 bg-surface-elevated" value={picked} onChange={setPicked}
        options={OPTIONS.map(o => {
          const on = picked.includes(o.id)
          const Icon = o.icon
          const title = t(`onboard.picker.options.${o.id}.title`)
          const tag = tagOf(o)
          return {
            value: o.id, label: title,
            content: (
              <div className="flex items-start gap-4 md:block">
                <span className={`grid shrink-0 place-items-center w-10 h-10 rounded-full ${on ? 'ecom-sel' : 'org-sage org-sage-text'}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <div className="min-w-0 pr-6 md:pr-0">
                  <h3 className="font-display font-black text-lg sm:text-xl md:mt-4">{title}</h3>
                  <p className="mt-1.5 text-sm text-foreground-secondary leading-relaxed">{t(`onboard.picker.options.${o.id}.copy`)}</p>
                  <span className="inline-flex items-center mt-3 px-2.5 py-0.5 rounded-full org-sand text-xs font-medium text-foreground-secondary">{tag}</span>
                </div>
              </div>
            ),
          }
        })} />
      <div className="mt-6">
        <button type="button" onClick={() => onContinue(picked)} disabled={picked.length === 0} className={`${primaryBtn} w-full sm:w-auto px-6`}>
          {tc('actions.continue')}
        </button>
      </div>
    </div>
  )
}
