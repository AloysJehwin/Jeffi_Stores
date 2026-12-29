import { ArrowRight } from 'lucide-react'
import Link from '@/components/i18n/LocaleLink'
import { ProductItem } from '@/components/visitor/site/code/common/SiteCard'
import { CodeImage } from '@/components/visitor/site/code/common/tiles'
import { PriceTagMark } from '@/components/visitor/site/code/parts/card/marks'
import type { ProductView, SiteCardSection, SiteData } from '@/lib/site/data/types'
import type { ThemeStyleId } from '@/lib/site/themes/catalog'

// The top of a preview's home page: the shop's name and its first products, two of them whole on a phone's first
// screen, in the manner of each design. The designs' own pages open with words about the shop or a wall of shelves.

interface Manner {
  section: string
  name: string
  town: string
  tile: string
  picture: string
  words: string
  product: string
  price: string
  all: string
  /** Soft colour behind the glass. */
  glow?: boolean
}

const PLAIN: Manner = {
  section: 'bg-surface',
  name: 'font-display text-2xl tracking-tight text-foreground md:text-4xl',
  town: 'text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted',
  tile: 'hover:opacity-90',
  picture: 'rounded-md',
  words: 'pt-2.5',
  product: 'text-sm text-foreground',
  price: 'text-sm font-medium text-foreground',
  all: 'min-h-11 font-medium uppercase tracking-[0.16em] text-foreground hover:text-primary-700',
}
const MANNERS: Partial<Record<ThemeStyleId, Manner>> = {
  glass: {
    section: 'relative isolate overflow-hidden bg-gradient-to-br from-primary-100 via-surface to-accent-100',
    name: 'font-display text-2xl font-bold tracking-tight text-secondary-900 md:text-5xl',
    town: 'text-sm font-medium text-primary-700',
    tile: 'rounded-2xl border border-white/60 bg-white/60 p-2 shadow-lg shadow-primary-900/10 hover:bg-white/80',
    picture: 'rounded-xl',
    words: 'px-1 pb-1 pt-2',
    product: 'text-sm font-semibold text-secondary-900',
    price: 'text-sm font-semibold text-primary-700',
    all: 'min-h-11 font-semibold text-secondary-900 hover:text-primary-700',
    glow: true,
  },
  brutalist: {
    section: 'border-b-4 border-secondary-900 bg-primary-50',
    name: 'font-display text-2xl uppercase leading-none text-secondary-900 md:text-5xl',
    town: 'font-mono text-xs uppercase tracking-widest text-secondary-900',
    tile: 'border-2 border-secondary-900 bg-white hover:bg-accent-400',
    picture: 'border-b-2 border-secondary-900',
    words: 'px-2.5 py-2',
    product: 'font-display text-sm uppercase leading-tight text-secondary-900',
    price: 'font-mono text-sm font-bold text-secondary-900',
    all: 'min-h-11 font-mono font-bold uppercase tracking-wider text-secondary-900 hover:underline',
  },
}

export default function Opening({ style, name, town, products, all }: { style: ThemeStyleId; name: string; town: string | null; products: ProductView[]; /** The words of the link to everything. */ all: string }) {
  const m = MANNERS[style] ?? PLAIN
  return (
    <section data-opening="" className={`${m.section} pb-8 pt-5 md:py-14`}>
      {m.glow && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute -start-24 -top-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl" />
          <div className="absolute -end-20 bottom-0 h-80 w-80 rounded-full bg-accent-300/40 blur-3xl" />
        </div>
      )}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 md:grid md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:gap-x-6 lg:px-8">
        <div className="min-w-0 space-y-1 break-words">
          <h1 className={m.name}>{name}</h1>
          {town && <p className={m.town}>{town}</p>}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-3 md:col-span-2 md:row-start-2 md:mt-8 md:grid-cols-4 md:gap-6">
          {products.map((p, i) => (
            <li key={p.slug} className="min-w-0">
              <Link href={p.url} className={`block h-full transition ${m.tile}`}>
                {/* The name stands below; without a picture its first letter fills the square. */}
                <div aria-hidden="true">
                  <CodeImage src={p.image} alt={p.name} aspect="1:1" sizes="(min-width: 1280px) 290px, (min-width: 768px) 24vw, 48vw" priority={i < 2} className={m.picture} />
                </div>
                <span className={`block space-y-1 ${m.words}`}>
                  <span className={`line-clamp-2 break-words ${m.product}`}>{p.name}</span>
                  <PriceTagMark product={p} className={`block ${m.price}`} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/products" className={`mt-3 inline-flex items-center gap-2 text-sm md:col-start-2 md:row-start-1 md:mt-0 ${m.all}`}>
          {all}
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 rtl:rotate-180" />
        </Link>
      </div>
    </section>
  )
}

/** Minimalist has no shelf that only shows products: the others go here, on the design's own cards. */
export function Shelf({ title, products, card, data }: { title: string; products: ProductView[]; card: SiteCardSection | null; data: SiteData }) {
  if (!products.length) return null
  return (
    <section className="border-t border-border-default bg-surface py-10 md:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="break-words font-display text-2xl tracking-tight text-foreground sm:text-3xl">{title}</h2>
        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-8 md:mt-8 md:grid-cols-4 md:gap-x-6">
          {products.map(p => (
            <ProductItem key={p.slug} product={p} card={card} data={data} aspect="4:5" />
          ))}
        </div>
      </div>
    </section>
  )
}
