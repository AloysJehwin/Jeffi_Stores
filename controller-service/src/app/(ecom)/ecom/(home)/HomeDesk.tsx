'use client'

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, Plus, Printer } from 'lucide-react'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import Link, { useEcomHref } from '../EcomLink'
import { Display, Slash } from '../_ui'
import { Art, type ArtKind } from '../_ui/art'
import { ABOUT_MAX, STORE_NAME_MAX } from '../_ui/store-name'
import type { QA } from '../_sections/faq-items'
import { answersFor, DESK_CARDS, readAsk, type Ask, type DeskCard } from './ask'
import { useAsk } from './AskProvider'
import StorePreview from './StorePreview'

// The first screen: the promise, one box to type into and the things to start with on one side, what the platform sells
// on the other; under it, live pieces of a store to pick. Typing or picking asks the visitor to sign in (AskProvider).

// i18n-keys: controller.ecom.site.home.v4.cards.*
// i18n-keys: controller.ecom.site.home.offers.*
// What the platform sells, as things on a shelf: a press starts with it. Pictures of uneven height, so the rows breathe.
const OFFERS = [
  { art: 'store', title: 'site.home.v4.cards.store', card: 'store', shape: 'aspect-[10/11] p-5 sm:p-7' },
  { art: 'showcase', title: 'site.home.v2.svcShowcase', card: 'showcase', shape: 'aspect-[10/9] p-4 pt-9 sm:p-6' },
  { art: 'messages', title: 'site.home.v4.cards.apis', card: 'apis', shape: 'aspect-square p-4 pt-9 sm:p-7' },
  { art: 'documents', title: 'site.home.v2.svcDocuments', card: 'apis', shape: 'aspect-square p-4 sm:p-7' },
  { art: 'domain', title: 'site.home.v2.svcDomains', card: 'store', shape: 'aspect-[10/8] p-4 pt-9 sm:p-6' },
  { art: 'server', title: 'site.home.v2.svcServer', card: 'price', shape: 'aspect-[10/11] p-4 pt-9 sm:p-7' },
] as const satisfies readonly { art: ArtKind; title: string; card: DeskCard; shape: string }[]
// Suggestions, each with what it opens; the last one is a question this page answers.
const CHIPS = [
  { key: 'site.home.v4.chips.clothes', card: 'store' },
  { key: 'site.home.v4.chips.salon', card: 'showcase' },
  { key: 'site.home.v4.chips.cost', card: 'price' },
  { key: 'site.faq.paymentsQ', card: 'question' },
] as const
const ORDER_NUMBER = '1042'

export default function HomeDesk({ facts, from, abroad, faqs }: { facts: string; /** The lowest plan price, as shown. */ from: string | null; abroad: boolean; faqs: QA[] }) {
  const t = useTranslations('controller.ecom')
  const localize = useEcomHref()
  const { signedIn, ask, question } = useAsk()
  const [text, setText] = useState('')
  const [shop, setShop] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  function send(raw: string) {
    const a = readAsk(raw)
    if (a) ask(a)
    else box.current?.focus()
  }
  const suggest = (card: Ask['card'], words: string) => {
    setText(words)
    ask({ card, text: words })
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    send(text)
  }

  return (
    <>
      <section className="grid w-full gap-x-6 gap-y-11 px-4 pb-14 pt-8 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)] lg:px-12 lg:pb-20 lg:pt-16 xl:grid-cols-[minmax(0,5fr)_minmax(0,11fr)]">
        <div className="flex min-w-0 flex-col items-start lg:pe-4">
          {abroad && <p className="mb-5 inline-flex max-w-full rounded-full bg-surface-elevated px-4 py-1.5 text-sm text-foreground-secondary">{t('site.home.v2.heroChipAbroad')}</p>}
          <Display as="h1" className="text-[clamp(2.5rem,12vw,3.75rem)] !leading-[1.02] !tracking-[-0.035em]">
            {t('site.home.heroLine1')} {t('site.home.heroLine2')}
          </Display>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-foreground-secondary sm:text-lg">{t('site.home.heroBody')}</p>

          {/* A plain GET form, so it works before the page's script has loaded. */}
          <form
            action={localize('/signup')}
            method="get"
            onSubmit={e => {
              e.preventDefault()
              send(text)
            }}
            className="ecom-field mt-7 flex w-full max-w-xl items-end gap-2 rounded-2xl !border-transparent bg-surface-elevated py-2 pe-2 ps-3 lg:max-w-none"
          >
            <input type="hidden" name="service" value="store" />
            <label htmlFor="desk-ask" className="sr-only">
              {t('site.home.v4.ask.label')}
            </label>
            <textarea
              ref={box}
              id="desk-ask"
              name="about"
              rows={2}
              dir="auto"
              value={text}
              maxLength={ABOUT_MAX}
              onChange={e => setText(e.target.value)}
              onKeyDown={onKey}
              placeholder={t('site.home.v4.ask.placeholder')}
              className="ecom-bare block min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-1 text-[16px] leading-relaxed text-foreground outline-none placeholder:text-foreground-muted"
            />
            <button type="submit" aria-label={t('site.home.v4.ask.send')} className="ecom-accent-bg ecom-focus hit-44 relative inline-flex h-11 max-md:h-control w-11 max-md:w-control shrink-0 items-center justify-center rounded-full">
              <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </button>
          </form>

          <ul className="mt-3 flex max-w-xl flex-wrap gap-2 lg:max-w-none">
            {CHIPS.map(c => (
              <li key={c.key}>
                <button
                  type="button"
                  onClick={() => suggest(c.card, t(c.key))}
                  className="ecom-focus inline-flex min-h-control items-center rounded-full bg-surface-elevated px-3.5 py-1 text-start text-[15px] text-foreground-secondary transition-colors hover:bg-[var(--org-frame)] hover:text-foreground"
                >
                  {t(c.key)}
                </button>
              </li>
            ))}
          </ul>

          {signedIn && question && <Answer question={question} found={answersFor(question, faqs)} onStart={() => ask({ card: 'store' })} />}

          <nav aria-label={t('site.home.v4.rail')} className="mt-8 flex w-full flex-col items-start">
            {DESK_CARDS.map((card, i) => (
              <button
                key={card}
                type="button"
                onClick={() => ask({ card })}
                className={`org-square ecom-focus rounded-lg py-1 text-start transition-colors hover:text-foreground max-md:min-h-control ${i ? 'text-[17px] text-foreground-muted' : 'text-xl text-foreground'}`}
              >
                {!i && <Slash />}
                {t(`site.home.v4.cards.${card}`)}
              </button>
            ))}
          </nav>
          <p className="mt-6 text-[15px] text-foreground-muted">{facts}</p>
        </div>

        <ul className="grid min-w-0 grid-cols-2 items-start gap-x-3 gap-y-7 sm:gap-x-4 md:grid-cols-3 md:gap-y-9">
          {OFFERS.map(o => (
            <li key={o.art} className="min-w-0">
              <button type="button" onClick={() => ask({ card: o.card })} className="org-square ecom-focus group block w-full rounded-2xl text-start">
                <span className={`relative flex items-center justify-center rounded-2xl bg-surface-elevated transition-colors group-hover:bg-[var(--org-frame)] ${o.shape}`}>
                  <Art kind={o.art} className="max-w-[15rem]" />
                  <span aria-hidden className="absolute end-3 top-3 grid h-10 w-10 place-items-center rounded-full bg-[var(--org-action)] text-white transition-colors group-hover:bg-[var(--org-accent)] max-md:end-2 max-md:top-2 max-md:h-9 max-md:w-9">
                    <Plus className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                </span>
                <span className="mt-3 block break-words text-lg leading-snug text-foreground max-md:text-base">{t(o.title)}</span>
                <span className="mt-0.5 block break-words text-[15px] leading-snug text-foreground-muted">{t(`site.home.offers.${o.art}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="w-full px-4 pb-14 sm:px-6 sm:pb-20 lg:px-12">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 rounded-2xl bg-surface-elevated p-4 sm:p-6">
            <h2 className="font-display text-xl font-black text-foreground">{t('site.home.v4.preview.title')}</h2>
            <form
              className="mt-3"
              onSubmit={e => {
                e.preventDefault()
                ask({ card: 'store', ...(shop.trim() ? { name: shop.trim() } : {}) })
              }}
            >
              <label htmlFor="desk-shop" className="mb-1.5 block text-sm font-semibold text-foreground">
                {t('site.home.v3.start.label')}
              </label>
              <div className="flex flex-wrap gap-2 md:[--ecom-control-h:2.75rem]">
                <input
                  id="desk-shop"
                  value={shop}
                  maxLength={STORE_NAME_MAX}
                  onChange={e => setShop(e.target.value)}
                  autoComplete="organization"
                  placeholder={t('site.home.v3.start.placeholder')}
                  dir="auto"
                  className="ecom-field h-11 min-w-0 flex-[1_1_12rem] text-ellipsis rounded-full bg-surface px-4 text-[16px] text-foreground placeholder:text-foreground-muted max-md:h-control md:px-3 md:text-sm"
                />
                <button type="submit" className="ecom-accent-bg ecom-focus inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold max-md:h-control">
                  {t('site.home.v4.preview.button')}
                </button>
              </div>
            </form>
            <div className="mt-4">
              <StorePreview name={shop} />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Tile title={t('site.home.v4.flow.title')} action={t('site.home.v4.flow.button')} onPick={() => ask({ card: 'demo' })}>
              <OrderFlow />
            </Tile>
            <Tile title={t('site.home.v4.cards.price')} action={t('site.home.comparePlans')} onPick={() => ask({ card: 'price' })}>
              {from && (
                <p className="text-sm text-foreground-secondary">
                  {t('site.home.v2.bandFrom')} <span className="mt-1 block font-display text-3xl font-black text-foreground">{from}</span>
                </p>
              )}
            </Tile>
            <Tile title={t('site.home.v4.cards.showcase')} action={t('site.showcaseOffer.cta', { days: SHOWCASE_TRIAL_DAYS })} onPick={() => ask({ card: 'showcase' })}>
              <p className="text-sm text-foreground-secondary">{t('site.showcaseOffer.lead')}</p>
            </Tile>
          </div>
        </div>
      </section>
    </>
  )
}

/** A card that is one button: its title, a piece of the product, and what happens on a press. */
function Tile({ title, action, onPick, children }: { title: string; action: string; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onPick} className="ecom-focus group flex flex-1 flex-col rounded-2xl bg-surface-elevated p-4 text-start transition-colors hover:bg-[var(--org-frame)] sm:p-6">
      <span className="font-display text-xl font-black text-foreground">{title}</span>
      <span className="mt-3 block w-full">{children}</span>
      <span className="ecom-accent-text mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold">
        {action}
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" aria-hidden />
      </span>
    </button>
  )
}

/** One order, from paid to stock, as the admin shows it. */
function OrderFlow() {
  const t = useTranslations('controller.ecom')
  return (
    <span className="flex flex-col gap-2 text-sm">
      <span className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3">
        <span className="min-w-0 break-words text-foreground">{t('site.home.v4.flow.paid', { number: ORDER_NUMBER })}</span>
        <Check className="h-4 w-4 shrink-0 text-[var(--org-mint-deep)]" aria-hidden />
      </span>
      <span className="org-band block rounded-2xl px-4 py-3">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 break-words">{t('site.home.v4.flow.label')}</span>
          <Printer className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
        </span>
        <span aria-hidden className="mt-2.5 block h-1 rounded-full bg-surface-secondary">
          <span className="block h-1 w-2/3 rounded-full bg-[var(--org-coral)]" />
        </span>
      </span>
      <span className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3">
        <span className="min-w-0 break-words text-foreground">{t('site.home.v4.flow.stock')}</span>
        <Check className="h-4 w-4 shrink-0 text-[var(--org-mint-deep)]" aria-hidden />
      </span>
    </span>
  )
}

/** The page's own answers to what was asked. */
function Answer({ question, found, onStart }: { question: string; found: QA[]; onStart: () => void }) {
  const t = useTranslations('controller.ecom')
  // A suggestion is a question's own words: its heading says it already.
  const own = found[0]?.q === question
  return (
    <div role="status" className="mt-5 w-full max-w-xl rounded-2xl lg:max-w-none bg-surface-elevated p-4 text-start sm:p-5">
      {!own && <p dir="auto" className="break-words text-sm font-semibold text-foreground-secondary">{question}</p>}
      {found.length ? (
        found.map((f, i) => (
          <div key={f.q} className={own && !i ? '' : 'mt-3'}>
            <p className="font-display text-lg font-black text-foreground">{f.q}</p>
            <p className="mt-1 text-sm leading-relaxed text-foreground-secondary">{f.a}</p>
          </div>
        ))
      ) : (
        <p className="mt-3 text-sm text-foreground">{t('site.home.v4.answer.none')}</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
        <button type="button" onClick={onStart} className="ecom-accent-bg ecom-focus inline-flex min-h-control items-center rounded-full px-4 py-1">
          {t('site.home.startStore')}
        </button>
        <Link href="/help" className="ecom-accent-text ecom-focus inline-flex min-h-control items-center hover:underline">
          {t('site.home.v4.answer.more')}
        </Link>
      </div>
    </div>
  )
}
