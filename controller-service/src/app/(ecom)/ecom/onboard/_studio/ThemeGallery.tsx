'use client'

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Check, Eye, Loader2, RotateCcw, X } from 'lucide-react'
import { paletteFrom } from '@jeffi/site-blocks'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { THEME_PALETTES, THEME_STYLES, themeIdOf, themeName, themeOfDirection, themeStyle, themeTokens, type ThemeAvailable, type ThemePalette, type ThemeStyleId } from '@/lib/site/themes/catalog'
import CouponField from '../../_ui/CouponField'
import { ghostBtn, noteCls, primaryBtn, secondaryBtn } from '../ui'
import { StudioError, isPayFirst, isPriceChanged, studioErrorText, studioGet, studioPost, studioProduct, studioUrl, type StudioView } from './api'
import { useCouponLine } from './coupon-line'
import { payForDesign, themeUnpaid } from './pay'
import StudioPreview, { DeviceToggle, usePreviewDevice } from './StudioPreview'
import { MiniUi, fontsLink, styleBlurb, type MiniUiLook } from './StylePreview'
import { arrowStep } from '@/lib/shared/reading-direction'

// Ready-made themes: five styles, five palettes each, every one a full site ready at once with the owner's details
// (lib/site/themes). Try one in the live preview before applying it; applying replaces the site (asked first when
// there is one) and uses no AI, so the free generation stays. Shared by the store's "Your site" step and the Showcase; a
// store pays for its first theme here (half its worth, as a gift, less a coupon), unless its design is paid for or
// promised free.

export type { ThemeAvailable }

/** Which styles are ready for this page's product (null when the server could not say, asked three times). */
export async function fetchThemes(): Promise<ThemeAvailable | null> {
  for (let n = 0; n < 3; n++) {
    if (n) await new Promise(r => setTimeout(r, 700 * n))
    const res = await fetch(studioUrl('theme'), { cache: 'no-store' }).catch(() => null)
    const data = res?.ok ? ((await res.json().catch(() => null)) as { available?: ThemeAvailable } | null) : null
    if (data?.available) return data.available
  }
  return null
}

const FONTS = fontsLink([...new Set(THEME_STYLES.flatMap(s => themeStyle(s).fonts.flat()))])

/** The mini storefront in a theme's own colours: the fill its buttons wear (INK in themes/catalog.ts) and its page. */
function lookOf(style: ThemeStyleId, p: ThemePalette): MiniUiLook {
  const t = themeTokens(style, p)
  const pr = paletteFrom(p.primary)
  const n = paletteFrom(p.neutral)
  const bg = style === 'luxury' ? n[900] : style === 'brutalist' || style === 'glass' ? pr[50] : style === 'playful' ? paletteFrom(p.accent)[50] : '#ffffff'
  return {
    display: t.fontDisplay,
    body: t.fontBody,
    bg,
    ink: style === 'luxury' ? '#f5efe6' : n[900],
    primary: style === 'brutalist' ? p.primary : style === 'luxury' ? pr[300] : pr[700],
    accent: style === 'luxury' ? paletteFrom(p.accent)[300] : p.accent,
    radius: t.radius,
    buttonShape: t.buttonShape,
    buttonStyle: t.buttonStyle,
    cardStyle: t.cardStyle,
    shadow: t.shadow,
    headingCase: t.headingCase,
    headingTracking: t.headingTracking,
  }
}

function Swatch({ p }: { p: ThemePalette }) {
  return <span aria-hidden className="block h-7 w-7 rounded-full" style={{ background: `conic-gradient(${p.primary} 0 50%, ${p.accent} 50% 75%, ${p.neutral} 75% 100%)` }} />
}

function StyleCard({
  style,
  name,
  ready,
  current,
  palette,
  busy,
  order,
  useLabel,
  onPalette,
  onPreview,
  onApply,
}: {
  /** The apply button's words when the theme is paid for first. */
  useLabel?: string
  /** Its place in the gallery: cards arrive one after another. */
  order: number
  style: ThemeStyleId
  name: string
  ready: boolean
  /** The palette the site wears now, when it is this style. */
  current: string | null
  palette: ThemePalette
  busy: boolean
  onPalette: (p: ThemePalette) => void
  onPreview: () => void
  onApply: () => void
}) {
  const t = useTranslations('controller.ecom')
  const st = themeStyle(style)
  const palettes = THEME_PALETTES[style]
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const at = palettes.indexOf(palette)
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : arrowStep(e.key, e.currentTarget as HTMLElement)
    if (!step) return
    e.preventDefault()
    const next = (at + step + palettes.length) % palettes.length
    onPalette(palettes[next])
    refs.current[next]?.focus()
  }
  const wearing = current === palette.id
  return (
    // Entrance is CSS so it leaves no transform behind; the tilt under the pointer takes over after it.
    <li
      className={`relative flex min-w-0 flex-col overflow-hidden rounded-[1.5rem] max-md:rounded-2xl border-2 bg-surface-elevated motion-safe:animate-fade-in-up motion-safe:duration-300 ${current ? 'border-[var(--org-burgundy)]' : 'border-border-default'} ${
        ready ? 'motion-safe:hover:[transform:perspective(900px)_rotateX(2deg)_rotateY(-2deg)_translateY(-3px)] hover:shadow-[0_22px_44px_-26px_rgb(42_16_22/0.45)]' : 'opacity-70'
      }`}
      style={{ animationDelay: `${order * 70}ms`, animationDuration: '450ms', animationFillMode: 'backwards', transitionProperty: 'transform, box-shadow, border-color' }}
    >
      <MiniUi look={lookOf(style, palette)} title={name} className="min-h-[8.5rem]" />
      <div className="flex-1 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold break-words text-foreground">{st.name}</h4>
            <p className="text-xs text-foreground-secondary">{styleBlurb(t, st)}</p>
          </div>
          {!ready ? (
            <span className="shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-medium text-foreground-muted">{t('studio.themes.comingSoon')}</span>
          ) : current ? (
            <span className="shrink-0 rounded-full org-sage org-sage-text px-2 py-0.5 text-[11px] font-semibold">{t('studio.themes.yourTheme')}</span>
          ) : null}
        </div>
        <div role="radiogroup" aria-label={t('studio.themes.colours', { style: st.name })} className="mt-3 flex flex-wrap gap-1.5" onKeyDown={onKey}>
          {palettes.map((p, i) => {
            const on = p.id === palette.id
            return (
              <button
                key={p.id}
                ref={el => {
                  refs.current[i] = el
                }}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={p.name}
                title={p.name}
                tabIndex={on ? 0 : -1}
                onClick={() => onPalette(p)}
                className={`ecom-focus rounded-full p-0.5 transition-shadow max-md:p-2 ${on ? 'shadow-[0_0_0_2px_var(--sel-bg)]' : 'hover:shadow-[0_0_0_2px_var(--color-border-secondary)]'}`}
              >
                <Swatch p={p} />
              </button>
            )
          })}
        </div>
        <p className="mt-1.5 text-xs text-foreground-muted" aria-live="polite">
          {wearing ? t('studio.themes.onSiteNow', { palette: palette.name }) : palette.name}
        </p>
      </div>
      <div className="flex border-t border-border-default">
        <button type="button" onClick={onPreview} disabled={!ready || busy} className="ecom-focus ecom-hover org-square flex min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-3 max-md:min-h-control text-center text-xs font-semibold text-foreground-secondary hover:text-foreground disabled:opacity-40">
          <Eye className="h-3.5 w-3.5" /> {t('studio.themes.preview')}
        </button>
        <button type="button" onClick={onApply} disabled={!ready || busy || wearing} className="ecom-focus ecom-hover org-square flex min-w-0 flex-1 items-center justify-center gap-1.5 border-s border-border-default px-2 py-3 max-md:min-h-control text-center text-xs font-semibold text-foreground hover:text-foreground disabled:opacity-40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} {useLabel ?? t('studio.themes.use')}
        </button>
      </div>
    </li>
  )
}

export default function ThemeGallery({
  name,
  view,
  available,
  pricing = false,
  onPrice,
  onView,
  onApplied,
  onCancel,
  onRetry,
}: {
  /** The store's (or business's) name, on the mini previews. */
  name: string
  view: StudioView | null
  /** Null when the list could not be read: `onRetry` asks for it again. */
  available: ThemeAvailable | null
  onRetry: () => void
  /** The price is being read again (onPrice, a store's gallery): a coupon came or went. */
  pricing?: boolean
  onPrice?: () => Promise<StudioView | null>
  /** The studio was opened (a preview needs a session). */
  onView: (v: StudioView) => void
  /** The theme is the site now. */
  onApplied: (v: StudioView, theme: string) => void
  /** Back to the site (when there is one). */
  onCancel?: () => void
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const money = usePlatformMoney()
  const s = view?.session ?? null
  const wearing = themeOfDirection(s?.direction)
  // A store's first theme is paid for before it is applied; one already paid for (or the AI's design) covers any other.
  const unpaid = themeUnpaid(view)
  const price = view?.quote?.theme
  const inr = (n: number) => money(Math.round(n), { fractionDigits: 0 })
  const useLabel = unpaid && price ? (price.totalInr ? t('studio.pay.themeUse', { price: inr(price.totalInr) }) : t('studio.pay.themeFree')) : undefined
  const couponLine = useCouponLine()
  const coupon = unpaid && price ? couponLine(price) : null
  const store = studioProduct() !== 'showcase'
  const hasSite = !!s && Object.keys(s.pages ?? {}).length > 0
  const home = studioProduct() === 'showcase' ? SHOWCASE_PAGE_KEY : 'store:home'
  const [picked, setPicked] = useState<Record<string, ThemePalette>>(() => (wearing ? { [wearing.style]: wearing.palette } : {}))
  const [busy, setBusy] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ style: ThemeStyleId; palette: ThemePalette; sessionId: string } | null>(null)
  const [page, setPage] = useState(home)
  const [device, setDevice] = usePreviewDevice()
  const top = useRef<HTMLDivElement>(null)
  const paletteOf = (style: ThemeStyleId) => picked[style] ?? THEME_PALETTES[style][0]
  const ready = (style: ThemeStyleId) => !!available?.[style]
  const anyReady = useMemo(() => THEME_STYLES.some(st => !!available?.[st]), [available])

  async function sessionId(): Promise<string | null> {
    if (s) return s.id
    setBusy('open')
    try {
      const v = await studioPost<StudioView>('theme', { action: 'open' })
      onView(v)
      return v.session?.id ?? null
    } catch (e) {
      showToast(studioErrorText(t, (e as Error).message), 'error')
      return null
    } finally {
      setBusy(null)
    }
  }

  async function tryOn(style: ThemeStyleId) {
    const id = await sessionId()
    if (!id) return
    setPage(home)
    setPreview({ style, palette: paletteOf(style), sessionId: id })
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function choose(style: ThemeStyleId, palette: ThemePalette, replace = hasSite) {
    const label = themeName(style, palette)
    if (
      replace &&
      !(await confirm({
        title: t('studio.themes.confirmTitle', { theme: label }),
        // A store paying for its design here has no free generation left to keep.
        message: store && ((!!view?.quote && view.quote.pay !== 'ask' && !s?.free_promised_at) || s?.free_used_at) ? t('studio.themes.confirmMessagePaid') : t('studio.themes.confirmMessage'),
        confirmLabel: t('studio.themes.use'),
        variant: 'danger',
      }))
    )
      return
    const id = themeIdOf(style, palette.id)
    if (unpaid && view?.quote) {
      // The session the payment is recorded on, then the checkout; closing it applies nothing.
      if (!(await sessionId())) return
      setBusy(id)
      try {
        const paid = await payForDesign('theme', { pay: view.quote.pay, total: view.quote.theme.totalInr, description: t('studio.pay.checkoutTheme'), theme: id })
        if (!paid) return
        onView(paid)
      } catch (e) {
        // A coupon used or taken in another tab: the new price, and the owner presses again.
        if (isPriceChanged(e) && onPrice) {
          const v = await onPrice()
          if (v?.quote) showToast(t('showcase.picture.priceChanged', { price: inr(v.quote.theme.totalInr) }), 'info')
          return
        }
        // Paid already (another tab): the studio again, and the theme is applied.
        const done = e instanceof StudioError && e.code === 'paid' ? await studioGet().catch(() => null) : null
        if (!done) {
          showToast(e instanceof StudioError ? studioErrorText(t, e.message) : t('studio.pay.checkoutFailed'), 'error')
          return
        }
        onView(done)
      } finally {
        setBusy(null)
      }
    }
    setBusy(id)
    try {
      const v = await studioPost<StudioView>('theme', { action: 'apply', theme: id, replace })
      setPreview(null)
      onApplied(v, label)
    } catch (e) {
      // A site made meanwhile (another tab): ask, then replace it.
      if (e instanceof StudioError && e.code === 'has_site' && !replace) {
        setBusy(null)
        await choose(style, palette, true)
        return
      }
      // Not paid for after all (the price wasn't loaded): the studio again, so the next try pays first.
      if (isPayFirst(e)) {
        const fresh = await studioGet().catch(() => null)
        if (fresh) onView(fresh)
        showToast(t('studio.pay.first'), 'info')
        return
      }
      showToast(studioErrorText(t, (e as Error).message), 'error')
    } finally {
      setBusy(null)
    }
  }

  const previewId = preview ? themeIdOf(preview.style, preview.palette.id) : null

  return (
    <div ref={top} className="scroll-mt-20 space-y-4">
      {FONTS && <link rel="stylesheet" href={FONTS} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h3 className="font-display text-xl font-black text-foreground">{t('studio.themes.title')}</h3>
          <p className="mt-1 text-sm text-foreground-secondary">
            {!store
              ? t('studio.themes.introShowcase')
              : unpaid && price
                ? `${t('studio.themes.introStoreBase')} ${t('studio.site.offerPrice', { list: inr(price.listInr), price: inr(price.priceInr) })}`
                : view?.allowance.designPaid || s?.free_used_at
                  ? t('studio.themes.introStoreBase')
                  : t('studio.themes.introStore')}
          </p>
          {unpaid && price && onPrice && (
            <>
              <div aria-live="polite" aria-busy={pricing}>{coupon && <p className="mt-1 break-words text-sm font-semibold text-foreground">{coupon}</p>}</div>
              <CouponField from="your_site" kinds={['design']} onChange={() => void onPrice()} className="mt-4 max-w-md" />
            </>
          )}
        </div>
        {onCancel && (
          <button type="button" onClick={onCancel} className={ghostBtn}>
            <ArrowLeft className="h-4 w-4" /> {t('studio.themes.backToSite')}
          </button>
        )}
      </div>

      {available && !anyReady && (
        <p className={`${noteCls} org-chrome text-foreground-secondary`}>{t('studio.themes.preparing')}</p>
      )}
      {!available && (
        <div role="alert" className={`${noteCls} org-peach flex flex-wrap items-center justify-between gap-3`}>
          <span className="min-w-0 text-foreground">{t('studio.themes.failed')}</span>
          <button type="button" onClick={onRetry} className={`${secondaryBtn} max-sm:w-full`}>
            <RotateCcw className="h-4 w-4" aria-hidden /> {t('studio.site.checkAgain')}
          </button>
        </div>
      )}

      {preview && previewId && (
        <div className="rounded-2xl border border-border-default bg-surface-elevated p-3 max-md:p-4 motion-safe:animate-fade-in sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-semibold break-words text-foreground">{themeName(preview.style, preview.palette)}</div>
              <div className="text-xs text-foreground-secondary">{t('studio.themes.previewNote')}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DeviceToggle value={device} onChange={setDevice} />
              <button type="button" onClick={() => choose(preview.style, preview.palette)} disabled={!!busy || pricing || (wearing?.style === preview.style && wearing.palette.id === preview.palette.id)} className={`${primaryBtn} px-4 py-2 max-md:min-h-control`}>
                {busy === previewId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {useLabel ?? t('studio.themes.use')}
              </button>
              <button type="button" onClick={() => setPreview(null)} aria-label={t('studio.themes.closePreview')} className="ecom-focus rounded-full p-2 text-foreground-muted ecom-hover hover:text-foreground max-md:grid max-md:size-control max-md:place-items-center">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <StudioPreview sessionId={preview.sessionId} page={page} device={device} version={0} query={{ theme: previewId }} onOpenPage={key => setPage(key)} />
          {page !== home && (
            <button type="button" onClick={() => setPage(home)} className={`${secondaryBtn} mt-3 px-4 py-2 max-md:min-h-control`}>
              <ArrowLeft className="h-4 w-4" /> {t('studio.themes.backHome')}
            </button>
          )}
        </div>
      )}

      {available && <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('studio.themes.listLabel')}>
        {THEME_STYLES.map((style, order) => (
          <StyleCard
            key={style}
            order={order}
            style={style}
            name={name}
            ready={ready(style)}
            current={wearing?.style === style ? wearing.palette.id : null}
            palette={paletteOf(style)}
            busy={!!busy || pricing}
            useLabel={useLabel}
            onPalette={p => {
              setPicked(x => ({ ...x, [style]: p }))
              if (preview?.style === style) setPreview({ ...preview, palette: p })
            }}
            onPreview={() => void tryOn(style)}
            onApply={() => void choose(style, paletteOf(style))}
          />
        ))}
      </ul>}
    </div>
  )
}
