'use client'

import { useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import OnboardWizard from './OnboardWizard'
import ServicePicker, { type ServiceChoice } from './ServicePicker'
import ServicesOnboard from './ServicesOnboard'
import OnboardShell from './OnboardShell'
import { useStartAtTop } from './fx'
import { ENTRY_STEPS, localizeSteps } from './steps'

// Step 0 for every new owner: pick services. Store → the full wizard (with extra services carried on
// submit); services only → the short wizard; Showcase → its own signup. `startWithStore`: a store was chosen before.
// `showcasePrice`: a Showcase site's month, on its card.
export default function OnboardEntry({ startWithStore = false, showcasePrice, ...props }: ComponentProps<typeof OnboardWizard> & { startWithStore?: boolean; showcasePrice: string }) {
  const router = useRouter()
  const t = useTranslations('controller.ecom')
  const entrySteps = localizeSteps(ENTRY_STEPS, t)
  const [choice, setChoice] = useState<ServiceChoice[] | null>(startWithStore ? ['store'] : null)
  useStartAtTop(choice)
  if (!choice) {
    return (
      <OnboardShell owner={props.owner} heading={t('onboard.entry.getStarted')} subheading={t('onboard.entry.pickNeed')} steps={entrySteps} current={0} groupTitle={t('onboard.entry.getStarted')}>
        <ServicePicker showcasePrice={showcasePrice} onContinue={c => (c.includes('showcase') ? router.push('/onboard/showcase') : setChoice(c))} />
      </OnboardShell>
    )
  }
  const extras = choice.filter((c): c is 'messaging' | 'documents' => c === 'messaging' || c === 'documents')
  if (choice.includes('store')) return <OnboardWizard {...props} extraServices={extras} />
  return (
    <OnboardShell
      owner={props.owner}
      heading={t('onboard.entry.yourWorkspace')}
      subheading={t('onboard.entry.readyAfterSubmit')}
      steps={entrySteps}
      current={1}
      groupTitle={t('onboard.entry.getStarted')}
      onSelect={() => setChoice(null)}
    >
      <ServicesOnboard services={extras} ownerName={props.ownerName ?? null} onBack={() => setChoice(null)} onStore={() => setChoice(['store'])} />
    </OnboardShell>
  )
}
