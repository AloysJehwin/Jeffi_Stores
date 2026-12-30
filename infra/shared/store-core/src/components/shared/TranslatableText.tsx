'use client'

// Text one person wrote to another (an RFQ note or message, a quotation note), with a "Translate / Show original"
// toggle into the viewer's language. Text already in their script shows as it is, with no toggle.
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { isLocale } from '@jeffi/i18n'
import { readsIn, type OnDemandKind } from '@/lib/i18n/content/on-demand-shared'

type Props = {
  text: string
  kind: OnDemandKind
  id: string
  /** The app's translate route: /api/business/translate or /api/admin/business/translate. */
  endpoint: string
}

export default function TranslatableText({ text, kind, id, endpoint }: Props) {
  const locale = useLocale()
  const t = useTranslations('common.translateText')
  const [translated, setTranslated] = useState<string | null>(null)
  const [showing, setShowing] = useState(false)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  if (!text || !isLocale(locale) || readsIn(text, locale)) return <>{text}</>

  async function toggle() {
    if (showing) return setShowing(false)
    if (translated) return setShowing(true)
    setState('loading')
    try {
      const res = await fetch(`${endpoint}?${new URLSearchParams({ kind, id, locale })}`, { credentials: 'include' })
      const data = await res.json().catch(() => null)
      if (!res.ok || typeof data?.text !== 'string') throw new Error('translate failed')
      setTranslated(data.text)
      setShowing(true)
      setState('idle')
    } catch {
      setState('failed')
    }
  }

  const label = state === 'loading' ? t('translating') : showing ? t('showOriginal') : state === 'failed' ? t('failed') : t('translate')
  return (
    <>
      {showing && translated ? translated : text}
      <button
        type="button"
        onClick={toggle}
        disabled={state === 'loading'}
        className="mt-1 block text-xs font-medium underline underline-offset-2 opacity-75 hover:opacity-100 disabled:opacity-50"
      >
        {label}
      </button>
    </>
  )
}
