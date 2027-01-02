'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Loader2, Sparkles, Wallet } from 'lucide-react'
import MediaChoices from '@/components/admin/ai/MediaChoices'
import { useMainButton } from '@/components/admin/ai/useMade'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import type { PictureShape, SpotPicture } from '@/lib/showcase/spots'
import type { PicturePrice } from '@controller/lib/showcase-builder/pictures'
import { readPrice, rupeePrice, sentPrice, type Priced, type ShownPrice } from '../../../_ui/shown-price'
import { fieldInput, fieldLabel, noteCls, primaryBtn, secondaryBtn } from '../../ui'

// A picture made by AI: the picture dialog's pane for it, and the buttons at the dialog's foot. The big one makes a
// picture, with its price on it, only until there is one to use.

export const BASE = '/api/ecom/onboard/showcase/pictures'

export async function send(url: string, body: object) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as Record<string, any> }
}

const RATIO: Record<PictureShape, number> = { wide: 16 / 9, landscape: 4 / 3, portrait: 4 / 5, square: 1 }

/** What the server says a picture costs. For a wallet in another currency the fields in rupees are left out. */
type Quote = Pick<PicturePrice, 'topUpUrl' | 'canPay'> & Partial<Priced> & { balanceInr?: number; balance?: ShownPrice | null }

interface Site {
  /** Newest first, each with what its place shows. */
  made: { pic: SpotPicture; subject: string; ratio: number }[]
  /** Width / height of the one on its way. */
  making: number | null
}

// Pictures made in this visit, per site: one paid for outlives the dialog, and one on its way isn't paid for twice.
const NONE: Site = { made: [], making: null }
const sites = new Map<string, Site>()
const watchers = new Set<() => void>()
const siteOf = (id: string | null) => (id && sites.get(id)) || NONE
const change = (id: string, to: Partial<Site>) => {
  sites.set(id, { ...siteOf(id), ...to })
  watchers.forEach(w => w())
}
const watch = (w: () => void) => {
  watchers.add(w)
  return () => void watchers.delete(w)
}

export type Maker = ReturnType<typeof useMakePicture>

export function useMakePicture({ shown, subject, shape, siteId, fail }: { shown: boolean; subject: string; shape: PictureShape; siteId: string | null; fail: (message: string | null) => void }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const [words, setWords] = useState(subject)
  const [price, setPrice] = useState<Quote | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const { made, making } = useSyncExternalStore(watch, () => siteOf(siteId), () => NONE)
  // This place's own come first and the newest of them is chosen; those of other places are there to be picked.
  const own = made.filter(m => m.subject === subject)
  const all = [...own, ...made.filter(m => m.subject !== subject)]
  const chosen = all.find(m => m.pic.image === picked) ?? own[0]

  const load = useCallback(async () => {
    if (!siteId) return false
    const p = await fetch(`${BASE}/generate?${new URLSearchParams({ siteId })}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    if (!readPrice(p, locale)) return false
    setPrice(p)
    return true
  }, [siteId, locale])
  // Back from adding money in another tab, the balance is read again.
  useEffect(() => {
    if (!shown) return
    void load()
    const again = () => void load()
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [shown, load])

  const make = async () => {
    if (!siteId || siteOf(siteId).making) return
    fail(null)
    if (words.trim().length < 3) return document.getElementById('picture-words')?.focus()
    // Never made without its price on the button: this press fetches it.
    if (!price) {
      if (!(await load())) fail(t('showcase.picture.walletDown'))
      return
    }
    change(siteId, { making: RATIO[shape] })
    const { ok, data } = await send(`${BASE}/generate`, { siteId, words: words.trim(), shape, ...sentPrice(price) }).catch(() => ({ ok: false, data: {} as Record<string, any> }))
    if (ok && typeof data.url === 'string') {
      const pic = { image: data.url, alt: typeof data.alt === 'string' ? data.alt : '' }
      change(siteId, { making: null, made: [{ pic, subject, ratio: RATIO[shape] }, ...siteOf(siteId).made] })
      setPicked(null)
      return void load()
    }
    change(siteId, { making: null })
    const now = data.code === 'price_changed' ? readPrice(data, locale) : null
    if (now) {
      setPrice({ ...price, priceInr: data.priceInr, price: data.price })
      return fail(t('showcase.picture.priceChanged', { price: now.text }))
    }
    if (data.code === 'wallet_low') return setPrice({ ...price, canPay: false, ...(data.balance || typeof data.balanceInr === 'number' ? { balanceInr: data.balanceInr, balance: data.balance } : {}) })
    fail(data.code === 'words' ? t('showcase.picture.wordsRefused') : data.code === 'wallet_unavailable' ? t('showcase.picture.walletDown') : t('showcase.picture.makeFailed'))
  }

  const cost = readPrice(price, locale)
  // The wallet's rupees are named beside a rupee price only.
  const balance = price?.balance?.text ?? (price?.balanceInr !== undefined && cost?.currency === PLATFORM_CURRENCY ? rupeePrice(price.balanceInr).text : null)
  return { words, setWords, price, cost: cost?.text ?? '', balance, short: price?.canPay === false, all, own: own.length, making, chosen, pick: setPicked, make }
}

export function MakePane({ maker, onUse }: { maker: Maker; onUse: (pic: SpotPicture) => void }) {
  const t = useTranslations('controller.ecom')
  const { words, setWords, price, cost, balance, short, all, own, making, chosen, pick } = maker
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="picture-words" className={fieldLabel}>
          {t('showcase.picture.wordsLabel')}
        </label>
        <textarea id="picture-words" className={`${fieldInput} h-24 resize-y`} maxLength={400} placeholder={t('showcase.picture.wordsPlaceholder')} value={words} onChange={e => setWords(e.target.value)} />
      </div>
      {short && (
        <div role="alert" className={`${noteCls} org-blush flex items-center gap-3`}>
          <Wallet className="h-5 w-5 shrink-0 org-ink-soft" aria-hidden />
          <p className="min-w-0 flex-1 break-words text-foreground">{t('showcase.picture.walletLow', { price: cost })}</p>
        </div>
      )}
      <p className="text-xs text-foreground-muted">
        {price && t('showcase.picture.priceNote', { price: cost })}
        {balance && ` ${t('showcase.picture.balance', { balance })}`}
      </p>
      <p role="status" className="sr-only">
        {making ? t('showcase.picture.making') : own ? t('showcase.picture.ready') : ''}
      </p>
      {(making || all.length > 0) && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-foreground">{t('showcase.picture.made')}</h3>
          <MediaChoices
            items={all.map(({ pic, ratio }) => ({ id: pic.image, url: pic.image, alt: pic.alt, ratio }))}
            fresh={own}
            chosen={chosen ? [chosen.pic.image] : []}
            onChosen={([image]) => pick(image)}
            making={making ? { places: 1, ratio: making } : null}
            onUse={making ? undefined : ([image]) => onUse(all.find(m => m.pic.image === image)!.pic)}
            words={{
              group: t('showcase.picture.made'),
              earlier: t('showcase.picture.earlier'),
              nth: (n, total) => t('showcase.picture.nth', { n, total }),
              size: (width, height) => t('showcase.picture.size', { width: String(width), height: String(height) }),
            }}
          />
        </div>
      )}
    </div>
  )
}

/** A fragment: the dialog's foot lays out its own children. */
export function MakeFooter({ maker, busy, onUse }: { maker: Maker; busy: string | null; onUse: (pic: SpotPicture) => void }) {
  const t = useTranslations('controller.ecom')
  const { price, cost, short, making, chosen, make } = maker
  const mainId = useMainButton(!!making)
  const main = { id: mainId, className: `${primaryBtn} max-md:w-full` }
  const quiet = { className: `${secondaryBtn} max-md:w-full` }
  return (
    <>
      {short && !making ? (
        <a key="money" href={price!.topUpUrl} target="_blank" rel="noopener noreferrer" {...(chosen ? quiet : main)}>
          <Wallet className="h-4 w-4 shrink-0" /> {t('showcase.studio.addMoney')}
        </a>
      ) : (
        <button key="make" type="button" onClick={() => void make()} disabled={!!busy || !!making} {...(chosen ? quiet : main)}>
          {making ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Sparkles className="h-4 w-4 shrink-0" />}
          {making ? t('showcase.picture.making') : !price ? t('showcase.picture.ai') : chosen ? t('showcase.picture.makeAgain', { price: cost }) : t('showcase.picture.make', { price: cost })}
        </button>
      )}
      {chosen && (
        <button key="use" type="button" onClick={() => onUse(chosen.pic)} disabled={!!busy || !!making} {...main}>
          {busy === 'use' ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Check className="h-4 w-4 shrink-0" />}
          {t('showcase.picture.useMade')}
        </button>
      )}
    </>
  )
}
