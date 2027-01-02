import { getTranslations } from 'next-intl/server'
import { Reveal } from '../_ui/motion'
import { bookMoney, type PlanPriceBook, type UnitId, type UnitPrice } from '@controller/lib/region/plan-price-book'
import { Slash } from '../_ui'

const GROUPS: { key: 'messages' | 'documents' | 'ai'; ids: UnitId[] }[] = [
  { key: 'messages', ids: ['sms', 'whatsapp', 'email'] },
  { key: 'documents', ids: ['invoice', 'quotation', 'receipt', 'packing_slip', 'label', 'purchase_order'] },
  // The Showcase design made for one owner is priced on the Showcase card, while it is sold.
  { key: 'ai', ids: ['studio_change', 'showcase_picture'] },
]
// Paid once in the sign-up's "Your site" step, before the store has a wallet, with GST in the price (lib/site-studio/design-payment.ts).
const DESIGNS: UnitId[] = ['site_design_ai', 'site_design_theme']

/** What a store pays per use from its wallet, as the book has it: messages, documents and AI work; then the designs paid at sign-up. */
export default async function UnitPrices({ book }: { book: PlanPriceBook }) {
  const t = await getTranslations('controller.ecom')
  const money = (n: number) => bookMoney(book, n)
  const price = (u: UnitPrice) =>
    u.freePerWeek ? t('pricing.book.freeThenEach', { count: u.freePerWeek, price: money(u.amount) }) : t('pricing.book.each', { price: money(u.amount) })
  const pick = (ids: UnitId[]) => ids.map(id => book.units.find(u => u.id === id)).filter((u): u is UnitPrice => !!u)
  const groups = GROUPS.map(g => ({ ...g, units: pick(g.ids) })).filter(g => g.units.length)
  const designs = pick(DESIGNS)
  if (!groups.length) return null

  const row = (u: UnitPrice, shown: string) => (
    <li key={u.id} className="flex items-baseline justify-between gap-3 py-2 text-sm" data-unit={u.id}>
      {/* i18n-keys: controller.ecom.pricing.book.units.* */}
      <span className="min-w-0 text-foreground-secondary">{t(`pricing.book.units.${u.id}`)}</span>
      <span className="shrink-0 text-end tabular-nums text-foreground">
        {u.list != null && (
          <>
            <span className="sr-only">{t('pricing.wasPrice', { price: money(u.list) })}</span>
            <span aria-hidden className="me-1.5 text-xs text-foreground-muted line-through">{money(u.list)}</span>
          </>
        )}
        {shown}
      </span>
    </li>
  )
  const card = 'min-w-0 rounded-2xl bg-surface-elevated p-5 sm:p-6'
  const head = 'text-xs font-semiboldst text-foreground-muted'

  return (
    <section className="w-full px-4 pb-16 sm:px-6 sm:pb-24 lg:px-12" aria-labelledby="unit-prices">
      <Reveal>
        <h2 id="unit-prices" className="font-display text-3xl font-black lg:text-4xl"><Slash />{t('pricing.book.unitsTitle')}</h2>
        <p className="mt-3 max-w-2xl text-foreground-secondary">{t('pricing.book.unitsIntro')}</p>
      </Reveal>
      <div className="mt-6 grid grid-cols-1 gap-5 sm:mt-10 md:grid-cols-3">
        {groups.map(g => (
          <div key={g.key} className={card} data-group={g.key}>
            {/* i18n-keys: controller.ecom.pricing.book.groups.* */}
            <h3 className={head}>{t(`pricing.book.groups.${g.key}`)}</h3>
            <ul className="mt-3 divide-y divide-border-default/60">{g.units.map(u => row(u, price(u)))}</ul>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-foreground-muted">{book.tax.shown ? t('pricing.book.unitsTax', { tax: book.tax.name ?? '' }) : t('pricing.book.unitsNoTax')}</p>
      {designs.length > 0 && (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:mt-10 md:grid-cols-3">
          <div className={card} data-group="design">
            <h3 className={head}>{t('pricing.book.groups.design')}</h3>
            <p className="mt-1 text-xs text-foreground-muted">
              {book.tax.shown ? t('pricing.book.designOnceTax', { tax: book.tax.name ?? '' }) : t('pricing.book.designOnce')}
            </p>
            <ul className="mt-3 divide-y divide-border-default/60">{designs.map(u => row(u, money(u.amount)))}</ul>
          </div>
        </div>
      )}
    </section>
  )
}
