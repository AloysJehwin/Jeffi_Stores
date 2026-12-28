'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { countryName, DEFAULT_LOCALE, LOCALE_INFO, storeLocaleChoices, type Locale } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, FormGrid, TextArea, TextInput } from '@/components/admin/kit/form'
import Ltr from '@/components/ui/Ltr'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { TRADES, type ShopTrade } from '@controller/lib/outreach/shops/model'
import { SIGNUP_ALLOWLIST } from '@controller/lib/region/signup-countries'
import { NAME_MAX, OWN_PRODUCTS_MAX, PREVIEWS_API, STAFF_VISIT, type MadePreview } from '@controller/lib/store-preview/model'
import { useCopyLink } from './copy-link'

/** A shop of the list the preview is for. */
export interface PreviewShop {
  id: string
  name: string
  trade: ShopTrade
  country: string
  city: string | null
  language: string
}

const FAULTS = ['name', 'trade', 'country', 'removed', 'failed'] as const
type Fault = (typeof FAULTS)[number]

const ownLanguage = (country: string): Locale => storeLocaleChoices(country).find(l => LOCALE_INFO[l].intl.endsWith(`-${country}`)) ?? DEFAULT_LOCALE
const speaks = (country: string, language: string) => (storeLocaleChoices(country) as string[]).includes(language)

function start(shop?: PreviewShop | null) {
  const country = shop?.country ?? SIGNUP_ALLOWLIST[0]
  return {
    name: shop?.name ?? '',
    trade: (shop?.trade ?? '') as ShopTrade | '',
    city: shop?.city ?? '',
    products: '',
    colours: '',
    country,
    language: shop && speaks(country, shop.language) ? shop.language : (ownLanguage(country) as string),
  }
}

/** Makes one preview and hands over its link. What was typed stays when the dialog is closed before that. */
export default function MakePreview({ open, shop, onClose, onMade }: { open: boolean; shop?: PreviewShop | null; onClose: () => void; onMade?: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const locale = useLocale()
  const copy = useCopyLink()
  const id = useId()
  const [v, setV] = useState(() => start(shop))
  const [busy, setBusy] = useState(false)
  const [fault, setFault] = useState<Fault | null>(null)
  const [made, setMade] = useState<MadePreview | null>(null)
  const note = useRef<HTMLParagraphElement>(null)
  const set = (change: Partial<typeof v>) => setV(old => ({ ...old, ...change }))

  // The answer may stand above or below what a phone shows of the form.
  useEffect(() => {
    if (!fault) return
    document.getElementById(`${id}-${fault}`)?.focus()
    note.current?.scrollIntoView?.({ block: 'nearest' })
  }, [fault, id])

  async function make(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const missing = !v.name.trim() ? 'name' : !v.trade ? 'trade' : null
    setFault(missing)
    if (missing) return document.getElementById(`${id}-${missing}`)?.focus()
    setBusy(true)
    const { ok, data } = await api<MadePreview & { code?: string }>(PREVIEWS_API, { method: 'POST', json: { ...v, shop: shop?.id } }).catch(() => ({ ok: false, data: {} as MadePreview & { code?: string } }))
    setBusy(false)
    if (!ok) return setFault(FAULTS.find(f => f === data.code) ?? 'failed')
    setMade(data)
    onMade?.()
  }

  function close() {
    onClose()
    if (!made) return
    setMade(null)
    setV(start(shop))
  }

  // Enter goes on to the next field: for a listed shop the form is complete from the start, and would be sent half typed.
  const next = (to: string) => ({
    enterKeyHint: 'next' as const,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
      e.preventDefault()
      document.getElementById(`${id}-${to}`)?.focus()
    },
  })
  // i18n-keys: controller.console.outreach.previews.errors.*, controller.console.outreach.shops.trades.*
  const error = (...at: Fault[]) => (fault && at.includes(fault) ? t(`outreach.previews.errors.${fault}`) : undefined)
  const below = shop ? error('country', 'removed', 'failed') : error('removed', 'failed')

  if (made)
    return (
      <Dialog
        open={open}
        onClose={close}
        title={t('outreach.previews.ready')}
        footer={
          <>
            <a href={`${made.url}${STAFF_VISIT}`} target="_blank" rel="noopener noreferrer" className={btnGhost}>{t('outreach.previews.open')}</a>
            <button type="button" className={btnPrimary} onClick={() => copy(made.url)}>{t('outreach.previews.copy')}</button>
          </>
        }
      >
        <div role="status" className="space-y-3 text-sm text-foreground">
          <p className="font-medium [overflow-wrap:anywhere]">{v.name.trim()}</p>
          <p className="select-all break-all rounded-lg border border-border-default bg-surface-secondary p-3 text-xs"><Ltr>{made.url}</Ltr></p>
          <p className="text-foreground-muted">
            {made.filling && `${t('outreach.previews.finding')} `}
            {t('outreach.previews.readyUntil', { date: dateIN(made.expiresAt, locale) })} {t('outreach.previews.readySend')}
          </p>
        </div>
      </Dialog>
    )

  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!busy}
      title={t('outreach.previews.make')}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy} onClick={close}>{tc('actions.cancel')}</button>
          <button type="submit" form={id} className={btnPrimary} disabled={busy}>{t(busy ? 'outreach.previews.making' : 'outreach.previews.make')}</button>
        </>
      }
    >
      <form id={id} onSubmit={make} noValidate className="space-y-4">
        <FormField label={t('outreach.previews.name')} htmlFor={`${id}-name`} required error={error('name')}>
          <TextInput id={`${id}-name`} value={v.name} maxLength={NAME_MAX} disabled={busy} autoComplete="off" autoCapitalize="words" aria-invalid={fault === 'name'} {...next('trade')} onChange={e => set({ name: e.target.value })} />
        </FormField>
        <FormGrid>
          <FormField label={t('outreach.shops.cols.trade')} htmlFor={`${id}-trade`} required error={error('trade')}>
            <AdminSelect
              id={`${id}-trade`} className="w-full" value={v.trade} disabled={busy} placeholder={t('outreach.previews.chooseTrade')}
              options={TRADES.map(o => ({ value: o, label: t(`outreach.shops.trades.${o}`) }))} onChange={trade => set({ trade: trade as ShopTrade })}
            />
          </FormField>
          <FormField label={t('outreach.previews.town')} htmlFor={`${id}-town`}>
            <TextInput id={`${id}-town`} value={v.city} maxLength={80} disabled={busy} autoComplete="off" autoCapitalize="words" {...next('products')} onChange={e => set({ city: e.target.value })} />
          </FormField>
        </FormGrid>
        <FormField label={t('outreach.previews.products')} htmlFor={`${id}-products`} hint={t('outreach.previews.productsHint', { max: OWN_PRODUCTS_MAX })}>
          <TextArea id={`${id}-products`} rows={4} value={v.products} maxLength={6000} disabled={busy} placeholder={t('outreach.previews.productsExample')} onChange={e => set({ products: e.target.value })} />
        </FormField>
        <FormField label={t('outreach.previews.colours')} htmlFor={`${id}-colours`} hint={t('outreach.previews.coloursHint')}>
          <TextInput id={`${id}-colours`} value={v.colours} maxLength={200} disabled={busy} autoComplete="off" placeholder={t('outreach.previews.coloursExample')} onChange={e => set({ colours: e.target.value })} />
        </FormField>
        <FormGrid>
          {!shop && (
            <FormField label={t('outreach.shops.country')} htmlFor={`${id}-country`} error={error('country')}>
              <AdminSelect
                id={`${id}-country`} className="w-full" value={v.country} disabled={busy}
                options={SIGNUP_ALLOWLIST.map(c => ({ value: c, label: countryName(c, locale) }))}
                onChange={country => set({ country, language: ownLanguage(country) })}
              />
            </FormField>
          )}
          <FormField label={t('outreach.previews.language')} htmlFor={`${id}-language`} hint={t('outreach.previews.languageHint')}>
            <AdminSelect
              id={`${id}-language`} className="w-full" value={v.language} disabled={busy}
              options={storeLocaleChoices(v.country).map(l => ({ value: l, label: LOCALE_INFO[l].label }))} onChange={language => set({ language })}
            />
          </FormField>
        </FormGrid>
        {below && <p ref={note} role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{below}</p>}
      </form>
    </Dialog>
  )
}
