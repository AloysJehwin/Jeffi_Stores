'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useToast } from '@/contexts/ToastContext'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import type { CustomView, CustomWishes, Price } from '@controller/lib/showcase-custom/types'
import { customUrl, readCustom, sendCustom, type CustomAction, type CustomAnswer } from './api'
import { clearChangesDraft, clearWishesDraft } from './draft'
import Note from './Note'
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

export default function CustomDesign({ siteId, tenantSlug, siteName, initial, callWishes, price: firstPrice, nowUrl }: {
  siteId: string
  tenantSlug: string
  siteName: string
  initial: CustomView | null
  callWishes: CustomWishes
  /** What it costs now, in the wallet's currency; null where it has no price in it yet (it cannot be ordered). */
  price: Price | null
  nowUrl: string | null
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const locale = useLocale()
  const router = useRouter()
  const { showToast } = useToast()
  const [design, setDesign] = useState(initial)
  const [price, setPrice] = useState(firstPrice)
  const [step, setStep] = useState<'form' | 'summary'>('form')
  const [busy, setBusy] = useState<CustomAction | null>(null)
  const [choosing, setChoosing] = useState<number | null>(null)
  const [problem, setProblem] = useState<{ action: CustomAction; answer: CustomAnswer } | null>(null)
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
        if (a.price !== undefined) setPrice(a.price)
        if (!a.ok) setProblem({ action, answer: a })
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
        {stage === 'failed' && (
          <Note id={`custom-failed:${design!.id}`}>{design!.refunded && design!.paid ? t('failedRefunded', { price: priceText(design!.paid, locale) }) : t('failedFree')}</Note>
        )}
        {step === 'form' || !open ? (
          <WishesForm siteId={siteId} siteName={siteName} initial={wishes} fromCall={!open && !!callWishes.text} busy={busy === 'start' || busy === 'wishes'}
            notice={<Problem answer={problem?.answer ?? null} className="mt-4" />}
            onNext={async w => {
              if (!open && !(await send('start'))) return
              if (!(await send('wishes', { wishes: w }))) return
              clearWishesDraft(siteId)
              setStep('summary')
            }} />
        ) : (
          <WishesSummary wishes={design!.wishes} price={price} busy={busy === 'confirm'} problem={problem?.answer ?? null} onEdit={() => setStep('form')}
            onPay={() => price && send('confirm', { price })} />
        )}
      </div>
    )
  }

  if (design.working) return <Working stage={design.stage} code={design.code} />

  if (stage === 'choose')
    return (
      <Openings siteId={siteId} tenantSlug={tenantSlug} openings={design.openings} busy={choosing} problem={<Problem answer={problem?.answer ?? null} className="mt-4" />}
        onChoose={async i => {
          setChoosing(i)
          await send('choose', { index: i })
          setChoosing(null)
        }} />
    )

  return (
    <Ready siteId={siteId} tenantSlug={tenantSlug} design={design} nowUrl={nowUrl} busy={busy} onAct={act}
      problem={problem?.action !== 'changes' && <Problem answer={problem?.answer ?? null} className="mt-4" />}
      changesProblem={problem?.action === 'changes' && <Problem answer={problem.answer} className="mt-4" />}
      onChanges={async w => {
        if (await send('changes', { wishes: w })) clearChangesDraft(siteId)
      }} />
  )
}
