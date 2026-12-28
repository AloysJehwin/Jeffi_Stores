'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useToast } from '@/contexts/ToastContext'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import type { CustomView, CustomWishes } from '@controller/lib/showcase-custom/types'
import { noteCls } from '../../../../onboard/ui'
import { customUrl, readCustom, sendCustom, type CustomAction, type CustomAnswer } from './api'
import Openings from './Openings'
import Problem from './Problem'
import Ready from './Ready'
import WishesForm from './WishesForm'
import WishesSummary from './WishesSummary'
import Working from './Working'

// The owner's custom design, stage by stage: wishes and what we will make (pay), the two openings being made, the
// choice, the rest being made and checked, the new design next to the site, the round of changes. While something is
// being made the page looks again by itself.

const POLL_MS = 8_000

export default function CustomDesign({ siteId, tenantSlug, siteName, initial, callWishes, priceInr: firstPrice, nowUrl }: {
  siteId: string
  tenantSlug: string
  siteName: string
  initial: CustomView | null
  callWishes: CustomWishes
  priceInr: number
  nowUrl: string | null
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const money = usePlatformMoney()
  const router = useRouter()
  const { showToast } = useToast()
  const [design, setDesign] = useState(initial)
  const [priceInr, setPrice] = useState(firstPrice)
  const [step, setStep] = useState<'form' | 'summary'>('form')
  const [busy, setBusy] = useState<CustomAction | null>(null)
  const [choosing, setChoosing] = useState<number | null>(null)
  const [problem, setProblem] = useState<CustomAnswer | null>(null)
  const url = customUrl(siteId, tenantSlug)
  const working = !!design?.working

  useEffect(() => {
    if (!working) return
    const timer = setInterval(async () => {
      const a = await readCustom(url)
      if (a.ok && a.design !== undefined) setDesign(a.design)
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [working, url])

  const send = useCallback(
    async (action: CustomAction, body?: Record<string, unknown>): Promise<boolean> => {
      setBusy(action)
      setProblem(null)
      try {
        const a = await sendCustom(url, action, body)
        if (a.design !== undefined) setDesign(a.design)
        if (typeof a.priceInr === 'number') setPrice(a.priceInr)
        if (!a.ok) setProblem(a)
        return a.ok
      } finally {
        setBusy(null)
      }
    },
    [url]
  )

  async function act(action: 'use' | 'back' | 'drop') {
    if (!(await send(action))) return
    showToast(action === 'use' ? t('ready.used') : action === 'back' ? t('ready.wentBack') : t('ready.dropped'), 'success')
    if (action !== 'drop') router.refresh()
  }

  const stage = design?.stage
  if (!design || stage === 'wishes' || stage === 'failed' || stage === 'dropped') {
    const open = stage === 'wishes'
    const wishes = open ? design!.wishes : callWishes
    return (
      <div className="space-y-4">
        {stage === 'failed' && <p className={`${noteCls} org-sand`}>{design!.refunded ? t('failedRefunded', { price: money(design!.paidInr, { fractionDigits: 0 }) }) : t('failedFree')}</p>}
        {step === 'form' || !open ? (
          <WishesForm siteId={siteId} siteName={siteName} initial={wishes} fromCall={!open && !!callWishes.text} busy={busy === 'start' || busy === 'wishes'}
            onNext={async w => {
              if (!open && !(await send('start'))) return
              if (await send('wishes', { wishes: w })) setStep('summary')
            }} />
        ) : (
          <WishesSummary wishes={design!.wishes} priceInr={priceInr} busy={busy === 'confirm'} problem={problem} onEdit={() => setStep('form')} onPay={() => send('confirm', { priceInr })} />
        )}
        {step === 'form' && <Problem answer={problem} />}
      </div>
    )
  }

  if (design.working) return <Working stage={design.stage} code={design.code} />

  if (stage === 'choose')
    return (
      <div className="space-y-4">
        <Openings siteId={siteId} tenantSlug={tenantSlug} openings={design.openings} busy={choosing}
          onChoose={async i => {
            setChoosing(i)
            await send('choose', { index: i })
            setChoosing(null)
          }} />
        <Problem answer={problem} />
      </div>
    )

  return (
    <div className="space-y-4">
      <Ready siteId={siteId} tenantSlug={tenantSlug} design={design} nowUrl={nowUrl} busy={busy} onAct={act} onChanges={w => send('changes', { wishes: w })} />
      <Problem answer={problem} />
    </div>
  )
}
