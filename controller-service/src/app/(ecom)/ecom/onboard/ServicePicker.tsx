'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Store, MessageSquare, FileText, PanelsTopLeft } from 'lucide-react'
import { SHOWCASE_OFFER } from '@/lib/showcase/offer'
import { Stagger, StaggerItem } from '../_ui/motion'
import PageHeader from '../dashboard/_components/PageHeader'
import { useVisitorAbroad } from '../_visitor/Visitor'
import { PopCheck } from './fx'
import { primaryBtn } from './ui'

export type ServiceChoice = 'store' | 'messaging' | 'documents' | 'showcase'

// i18n-keys: controller.ecom.onboard.picker.options.*
const OPTIONS: { id: ServiceChoice; icon: typeof Store; payg?: boolean; gst?: boolean }[] = [
  { id: 'store', icon: Store, gst: true },
  { id: 'showcase', icon: PanelsTopLeft },
  { id: 'messaging', icon: MessageSquare, payg: true },
  { id: 'documents', icon: FileText, payg: true, gst: true },
]

// Showcase has its own signup (/onboard/showcase), so it is picked on its own; the others can be added later.
function pick(prev: ServiceChoice[], next: ServiceChoice[]): ServiceChoice[] {
  const added = next.filter(x => !prev.includes(x))
  if (added.includes('showcase')) return ['showcase']
  return added.length ? next.filter(x => x !== 'showcase') : next
}

export default function ServicePicker({
  initial = [],
  showcasePrice,
  onContinue,
}: {
  initial?: ServiceChoice[]
  /** What a Showcase site costs a month, as the page read it for this visitor. */
  showcasePrice: string
  onContinue: (choice: ServiceChoice[]) => void
}) {
  const [picked, setPickedRaw] = useState<ServiceChoice[]>(initial)
  const setPicked = (next: ServiceChoice[]) => setPickedRaw(prev => pick(prev, next))
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const abroad = useVisitorAbroad()
  const tagOf = (o: (typeof OPTIONS)[number]) => {
    if (o.payg) return t('onboard.picker.payAsYouGo')
    if (o.id === 'showcase') return t('onboard.picker.options.showcase.tag', { count: SHOWCASE_OFFER.freeDays, amount: showcasePrice })
    return t('onboard.picker.options.store.tag')
  }
  return (
    <div className="w-full">
      <PageHeader eyebrow={t('onboard.entry.getStarted')} title={t('onboard.picker.title')} description={t('onboard.picker.description')} />
      <div role="group" aria-label={t('onboard.picker.servicesAria')}>
        <Stagger className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {OPTIONS.map(o => {
            const on = picked.includes(o.id)
            const Icon = o.icon
            return (
              <StaggerItem key={o.id} className="flex min-w-0">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? picked.filter(x => x !== o.id) : [...picked, o.id])}
                  className={`ecom-lift ecom-focus relative flex min-w-0 flex-1 flex-col justify-start rounded-2xl border p-5 text-start max-md:rounded-xl sm:p-6 ${on ? 'border-[var(--sel-bg)] bg-[var(--org-frame)] shadow-[0_0_0_1px_var(--sel-bg)]' : 'border-transparent bg-surface-elevated'}`}
                >
                  <div className="flex w-full items-start gap-4 md:block">
                    <span className={`grid shrink-0 place-items-center w-10 h-10 rounded-full transition-colors ${on ? 'org-accent-bg' : 'bg-[var(--org-action)] text-white'}`}>
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0 pe-6 md:pe-0">
                      <h3 className="font-display font-black text-lg break-words sm:text-xl md:mt-4">{t(`onboard.picker.options.${o.id}.title`)}</h3>
                      <p className="mt-1.5 text-sm text-foreground-secondary leading-relaxed">{t(`onboard.picker.options.${o.id}.${o.gst && abroad ? 'copyAbroad' : 'copy'}`)}</p>
                      <span className="inline-flex max-w-full items-center mt-3 px-2.5 py-0.5 rounded-xl org-mist text-xs font-medium text-foreground-secondary">{tagOf(o)}</span>
                    </div>
                  </div>
                  {on && <PopCheck className="absolute end-3 top-3 h-6 w-6 org-accent-bg" iconClassName="h-3.5 w-3.5" />}
                </button>
              </StaggerItem>
            )
          })}
        </Stagger>
      </div>
      <div className="mt-6">
        <button type="button" onClick={() => onContinue(picked)} disabled={picked.length === 0} className={`${primaryBtn} w-full sm:w-auto px-6`}>
          {tc('actions.continue')}
        </button>
      </div>
    </div>
  )
}
