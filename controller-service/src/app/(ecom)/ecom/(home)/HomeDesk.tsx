'use client'

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowUp, Check, Code2, Globe, MousePointerClick, Plus, Printer, Store, Tags, type LucideIcon } from 'lucide-react'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import Link, { useEcomHref } from '../EcomLink'
import { Display } from '../_ui'
import { ABOUT_MAX, STORE_NAME_MAX } from '../_ui/store-name'
import type { QA } from '../_sections/faq-items'
import { answersFor, DESK_CARDS, readAsk, type Ask, type DeskCard } from './ask'
import { useAsk } from './AskProvider'
import StorePreview from './StorePreview'

// The first screen, laid out like a chat assistant: a rail of things to start, one box to type into, suggestions, and
// live pieces of a store to pick. Typing or picking asks the visitor to sign in (AskProvider).

// i18n-keys: controller.ecom.site.home.v4.cards.*
const CARD_ICON: Record<DeskCard, LucideIcon> = { store: Store, showcase: Globe, demo: MousePointerClick, price: Tags, apis: Code2 }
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
    <section className="grid w-full lg:min-h-[calc(100dvh-3.5rem)] lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label={t('site.home.v4.rail')} className="hidden flex-col gap-1 border-e border-border-default p-4 lg:flex">
        <button type="button" onClick={() => ask({ card: 'store' })} className="ecom-accent-bg ecom-focus mb-3 inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 max-md:min-h-control text-sm font-semibold">
          <Plus className="h-4 w-4" aria-hidden />
          {t('site.home.startStore')}
        </button>
        {DESK_CARDS.map(card => {
          const Icon = CARD_ICON[card]
          return (
            <button key={card} type="button" onClick={() => ask({ card })} className="ecom-hover ecom-focus flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 max-md:min-h-control text-start text-sm text-foreground">
              <Icon className="org-burgundy-text h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{t(`site.home.v4.cards.${card}`)}</span>
            </button>
          )
        })}
        <div className="mt-auto flex flex-col border-t border-border-default pt-3 text-sm text-foreground-secondary">
          {(
            [
              ['/apps', t('site.footer.apps')],
              ['/pricing', t('site.nav.pricing')],
              ['/help', t('help.navLabel')],
            ] as const
          ).map(([href, label]) => (
            <Link key={href} href={href} className="ecom-hover ecom-focus max-md:hit-44 relative rounded-xl px-3 py-1.5">
              {label}
            </Link>
          ))}
        </div>
      </nav>

      <div className="mx-auto w-full min-w-0 max-w-5xl px-4 pb-14 pt-8 sm:px-6 sm:pt-14 lg:px-10">
        <div className="text-center">
          {abroad && (
            <p className="mb-4 inline-flex max-w-full rounded-full border border-border-secondary px-3 py-1 text-xs font-semibold text-foreground-secondary">{t('site.home.v2.heroChipAbroad')}</p>
          )}
          <Display as="h1" className="text-4xl sm:text-6xl">
            {t('site.home.heroLine1')} <span className="ecom-accent-text ecom-italic block">{t('site.home.heroLine2')}</span>
          </Display>
          <p className="mx-auto mt-4 max-w-2xl text-balance text-base leading-relaxed text-foreground-secondary sm:text-lg">{t('site.home.heroBody')}</p>
        </div>

        {/* A plain GET form, so it works before the page's script has loaded. */}
        <form
          action={localize('/signup')}
          method="get"
          onSubmit={e => {
            e.preventDefault()
            send(text)
          }}
          className="ecom-field mx-auto mt-7 max-w-3xl rounded-3xl bg-surface-elevated p-3 shadow-[0_24px_60px_-28px_rgb(115_23_42/0.45)] sm:mt-9 sm:p-4"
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
            className="ecom-bare block w-full resize-none border-0 bg-transparent px-2 py-1 text-[16px] leading-relaxed text-foreground outline-none placeholder:text-foreground-muted sm:text-lg"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="min-w-0 px-2 text-start text-xs text-foreground-muted">{facts}</p>
            <button type="submit" aria-label={t('site.home.v4.ask.send')} className="ecom-accent-bg ecom-focus hit-44 relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full max-md:h-control max-md:w-control">
              <ArrowUp className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </form>

        <ul className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-center gap-2">
          {CHIPS.map(c => (
            <li key={c.key}>
              <button
                type="button"
                onClick={() => suggest(c.card, t(c.key))}
                className="ecom-hover ecom-focus inline-flex min-h-control items-center rounded-full border border-border-secondary px-3.5 py-1 text-sm text-foreground-secondary"
              >
                {t(c.key)}
              </button>
            </li>
          ))}
        </ul>

        {signedIn && question && <Answer question={question} found={answersFor(question, faqs)} onStart={() => ask({ card: 'store' })} />}

        <div className="mt-10 grid gap-4 sm:mt-12 lg:grid-cols-2">
          <div className="min-w-0 rounded-3xl border border-border-default bg-surface-elevated p-4 sm:p-5">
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
      </div>
    </section>
  )
}

/** A card that is one button: its title, a piece of the product, and what happens on a press. */
function Tile({ title, action, onPick, children }: { title: string; action: string; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onPick} className="ecom-focus group flex flex-1 flex-col rounded-3xl border border-border-default bg-surface-elevated p-4 text-start hover:border-border-secondary sm:p-5">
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
      <span className="flex items-center justify-between gap-3 rounded-2xl border border-border-default bg-surface px-4 py-3">
        <span className="min-w-0 break-words text-foreground">{t('site.home.v4.flow.paid', { number: ORDER_NUMBER })}</span>
        <Check className="h-4 w-4 shrink-0 text-[var(--org-sage-deep)]" aria-hidden />
      </span>
      <span className="org-band block rounded-2xl px-4 py-3">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 break-words">{t('site.home.v4.flow.label')}</span>
          <Printer className="h-4 w-4 shrink-0 text-[var(--org-gold)]" aria-hidden />
        </span>
        <span aria-hidden className="mt-2.5 block h-1 rounded-full bg-[rgb(245_228_203/0.2)]">
          <span className="block h-1 w-2/3 rounded-full bg-[var(--org-gold)]" />
        </span>
      </span>
      <span className="flex items-center justify-between gap-3 rounded-2xl border border-border-default bg-surface px-4 py-3">
        <span className="min-w-0 break-words text-foreground">{t('site.home.v4.flow.stock')}</span>
        <Check className="h-4 w-4 shrink-0 text-[var(--org-sage-deep)]" aria-hidden />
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
    <div role="status" className="mx-auto mt-6 max-w-3xl rounded-3xl border border-border-default bg-surface-elevated p-4 text-start sm:p-5">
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
