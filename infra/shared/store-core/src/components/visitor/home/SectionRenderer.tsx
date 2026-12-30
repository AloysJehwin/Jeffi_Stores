import { useTranslations } from 'next-intl'
import HeroCarousel from '@/components/visitor/HeroCarousel'
import { ContentBlock } from '@/components/visitor/site/ContentBlocks'
import ComposedBlock from '@/components/visitor/site/ComposedBlock'
import CodeSection from '@/components/visitor/site/code/CodeSection'
import type { CompiledSection } from '@/lib/site/code/compile'
import type { ComposedData } from '@/lib/site/composed-data'
import { isContentBlock } from '@/lib/site/blocks'
import OfferSlider from '@/components/visitor/OfferSlider'
import FeaturedForYou from '@/components/visitor/FeaturedForYou'
import TrustStrip, { type TrustStripItem } from './TrustStrip'
import CategoryGrid from './CategoryGrid'
import ProductRowSection from './ProductRowSection'
import BrandCarousel from './BrandCarousel'
import CategoryShowcase from './CategoryShowcase'
import DealOfTheDay from './DealOfTheDay'
import PromoBanner from './PromoBanner'
import Benefits, { type BenefitItem } from './Benefits'
import WhyUs, { type WhyUsItem } from './WhyUs'
import AboutSection from './AboutSection'
import BusinessCta from './BusinessCta'
import CountdownDealBanner from './CountdownDealBanner'
import TestimonialWall from './TestimonialWall'
import CategoryTabs from './CategoryTabs'
import BlogTeaser, { type BlogTeaserItem } from './BlogTeaser'
import SocialStrip, { type SocialStripItem } from './SocialStrip'
import ValueStats from './ValueStats'
import MotionHero from './MotionHero'
import Stories from './Stories'
import ProductSpotlight from './ProductSpotlight'
import RewardsGame from './RewardsGame'
import SlidesSection from './SlidesSection'
import RecentlyViewed from '@/components/visitor/RecentlyViewed'
import BusinessProducts from './business/BusinessProducts'
import BusinessQuotes from './business/BusinessQuotes'
import BusinessAccount from './business/BusinessAccount'
import { toBusinessSection } from './business/business-home'
import {
  sectionLayout,
  sectionLimit,
  configNumber,
  justLandedDays,
  launchedWithin,
  motionHeroIntervalMs,
  motionHeroSlides,
  rewardsGamePublic,
  safeHref,
  sectionAspect,
  sectionSides,
  spotlightConfig,
  storyGroups,
  SECTION_COPY_DEFAULTS,
  type HomepageSection,
  type SlidesData,
} from '@/lib/catalog/homepage-sections'
import { cardPropsFor } from '@/lib/catalog/product-card-props'
import type { SectionData } from '@/lib/catalog/homepage-model'
import type {
  CategoryTab,
  CountdownDealData,
  SpotlightData,
  Testimonial,
  ValueStat,
} from '@/lib/catalog/homepage-extras'
import type { ProductOffer } from '@/lib/catalog/product-offers-shared'

export type { SectionData } from '@/lib/catalog/homepage-model'

// Per-row styling that the hardcoded page applied by position. Index 0/1/2 reproduce the
// Featured / New Arrivals / Best Sellers looks so a default layout renders unchanged.
const ROW_STYLES = [
  {
    sectionClassName: 'py-12 md:py-20 bg-surface-secondary',
    eyebrowClassName: 'text-primary-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1',
    headingClassName: 'text-2xl md:text-4xl font-black text-foreground tracking-tight',
    gridClassName: 'grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5',
    accentBarClassName: 'w-1 h-10 bg-primary-500 rounded-full',
  },
  {
    sectionClassName: 'py-12 md:py-20 bg-surface',
    eyebrowClassName: 'text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1',
    headingClassName: 'text-2xl md:text-4xl font-black text-foreground tracking-tight',
    gridClassName: 'grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5',
    accentBarClassName: 'w-1 h-10 bg-accent-500 rounded-full',
  },
  {
    sectionClassName: 'py-12 md:py-16 bg-surface-secondary',
    eyebrowClassName: 'text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1',
    headingClassName: 'text-2xl md:text-3xl font-black text-foreground tracking-tight',
    gridClassName: 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4',
    inlineViewAllArrow: true,
  },
]

// Tiles are admin-authored jsonb, so anything malformed is dropped rather than crashing the page.
function tiles<T>(raw: unknown, keys: (keyof T & string)[]): T[] | null {
  if (!Array.isArray(raw)) return null
  const rows = raw.filter(
    (r): r is Record<string, unknown> =>
      !!r && typeof r === 'object' && keys.every(k => typeof (r as Record<string, unknown>)[k] === 'string')
  )
  return rows.length > 0 ? (rows as T[]) : null
}

// An optional clip URL from admin jsonb.
const clip = (raw: unknown): string | undefined => (typeof raw === 'string' ? (safeHref(raw) ?? undefined) : undefined)

export default function SectionRenderer({
  section,
  data,
  rowIndex,
  portal = 'storefront',
  preview = false,
}: {
  section: HomepageSection
  data: SectionData
  rowIndex: number
  /** Whose prices and links the product cards use: an approved business on the business homepage. */
  portal?: 'storefront' | 'business'
  /** The Site Builder canvas (a preview token): code sections carry their `data-e` node ids. */
  preview?: boolean
}) {
  const cfg = (section.config ?? {}) as Record<string, unknown>
  const carousel = sectionLayout(section) === 'carousel'
  const extra = data.extras.get(section.id)
  const aspect = sectionAspect(section)
  const sides = sectionSides(section)
  const tr = useTranslations('storefront')
  const tc = useTranslations('common.actions')

  switch (section.type) {
    case 'hero':
      return <HeroCarousel slides={data.heroSlides} />

    case 'offer_slider':
      if (data.offers.length === 0) return null
      return (
        <OfferSlider offers={data.offers} title={section.title} eyebrow={section.eyebrow} aspect={aspect} sides={sides} />
      )

    case 'trust_strip':
      return (
        <TrustStrip
          freeShippingThreshold={data.freeShippingThreshold}
          items={tiles<TrustStripItem>(cfg.items, ['icon', 'label'])}
          codEnabled={data.codEnabled ?? true}
          flagshipCopy={data.flagshipCopy}
        />
      )

    case 'category_grid':
      if (data.mainCategories.length === 0) return null
      return (
        <CategoryGrid
          categories={data.mainCategories}
          title={section.title}
          eyebrow={section.eyebrow}
          carousel={carousel}
          aspect={aspect}
        />
      )

    case 'brand_carousel':
      if (data.topBrands.length === 0) return null
      return (
        <BrandCarousel brands={data.topBrands} title={section.title} eyebrow={section.eyebrow} carousel={carousel} />
      )

    case 'category_showcase':
      if (data.categoryShowcase.length === 0) return null
      return (
        <CategoryShowcase
          items={data.categoryShowcase}
          gstEnabled={data.gstEnabled}
          title={section.title}
          eyebrow={section.eyebrow}
          carousel={carousel}
          aspect={aspect}
        />
      )

    case 'deal_of_the_day':
      if (data.dealOfTheDay.length === 0) return null
      return (
        <DealOfTheDay
          products={data.dealOfTheDay}
          gstEnabled={data.gstEnabled}
          title={section.title}
          eyebrow={section.eyebrow}
          countdownEndsAt={typeof cfg.countdownEndsAt === 'string' ? cfg.countdownEndsAt : null}
          portal={portal}
        />
      )

    case 'product_row': {
      const products = data.productRows.get(section.id) ?? []
      if (products.length === 0) return null
      const style = ROW_STYLES[rowIndex % ROW_STYLES.length]
      const newDays = justLandedDays(section)
      return (
        <ProductRowSection
          title={section.title ?? tr('home.products')}
          eyebrow={section.eyebrow ?? ''}
          products={products}
          gstEnabled={data.gstEnabled}
          viewAllHref={section.cta_url ?? SECTION_COPY_DEFAULTS.product_row.ctaUrl}
          viewAllLabel={section.cta_label ?? tr('home.viewAll')}
          carousel={carousel}
          badgeFor={newDays ? p => (launchedWithin(p, newDays) ? tr('siteProduct.badge.new') : null) : undefined}
          imageAspect={aspect}
          portal={portal}
          {...style}
        />
      )
    }

    case 'promo_banner':
      return (
        <PromoBanner
          title={section.title}
          subtitle={section.subtitle}
          eyebrow={section.eyebrow}
          imageUrl={typeof cfg.imageUrl === 'string' ? cfg.imageUrl : null}
          imageUrlMobile={typeof cfg.imageUrlMobile === 'string' ? cfg.imageUrlMobile : null}
          blurhash={typeof cfg.blurhash === 'string' ? cfg.blurhash : null}
          video={clip(cfg.video)}
          ctaLabel={section.cta_label}
          ctaUrl={section.cta_url}
          aspect={aspect}
          sides={sides}
        />
      )

    case 'featured_for_you':
      return <FeaturedForYou title={section.title} variant={portal === 'business' ? 'business' : 'visitor'} />

    case 'benefits':
      return (
        <Benefits
          title={section.title}
          eyebrow={section.eyebrow}
          items={tiles<BenefitItem>(cfg.items, ['icon', 'title', 'sub'])}
          flagshipCopy={data.flagshipCopy}
        />
      )

    case 'why_us':
      return (
        <WhyUs
          title={section.title}
          eyebrow={section.eyebrow}
          items={tiles<WhyUsItem>(cfg.items, ['icon', 'title', 'desc', 'color'])}
          flagshipCopy={data.flagshipCopy}
        />
      )

    case 'about':
      return (
        <AboutSection
          eyebrow={section.eyebrow}
          title={section.title}
          aboutCopy={section.subtitle || data.aboutCopy}
          body={typeof cfg.body === 'string' ? cfg.body : null}
          imageUrl={typeof cfg.imageUrl === 'string' ? cfg.imageUrl : null}
          video={clip(cfg.video)}
          ctaLabel={section.cta_label}
          ctaUrl={section.cta_url}
          stats={tiles<{ value: string; label: string }>(cfg.stats, ['value', 'label']) ?? data.stats}
          storeName={data.storeName}
          flagshipCopy={data.flagshipCopy}
        />
      )

    case 'business_cta':
      return (
        <BusinessCta
          businessLandingUrl={data.businessLandingUrl}
          businessSignupUrl={data.businessSignupUrl}
          title={section.title}
          subtitle={section.subtitle}
          ctaLabel={section.cta_label}
          ctaUrl={section.cta_url}
          flagshipCopy={data.flagshipCopy}
        />
      )

    case 'countdown_deal': {
      const deal = extra as CountdownDealData | null | undefined
      if (!deal) return null
      return (
        <CountdownDealBanner
          product={cardPropsFor([deal.product], data.gstEnabled)[0]}
          endsAt={deal.endsAt}
          eyebrow={section.eyebrow}
          title={section.title}
          ctaLabel={section.cta_label}
          aspect={aspect}
        />
      )
    }

    case 'testimonials': {
      const items = (extra as Testimonial[] | undefined) ?? []
      if (items.length === 0) return null
      return <TestimonialWall items={items} eyebrow={section.eyebrow} title={section.title} carousel={carousel} />
    }

    case 'recently_viewed':
      return (
        <RecentlyViewed
          title={section.title ?? tr('listing.recentlyViewed')}
          limit={sectionLimit(section, 6)}
          minItems={configNumber(section, 'minItems', 2, 12)}
          className="container mx-auto px-4 py-12 md:py-16"
        />
      )

    case 'category_tabs': {
      const tabs = (extra as CategoryTab[] | undefined) ?? []
      if (tabs.length === 0) return null
      return (
        <CategoryTabs
          tabs={tabs.map(t => ({
            id: t.id,
            name: t.name,
            slug: t.slug,
            products: cardPropsFor(t.products, data.gstEnabled),
          }))}
          eyebrow={section.eyebrow}
          title={section.title}
          portal={portal}
        />
      )
    }

    case 'bundle_spotlight':
    case 'back_in_stock': {
      const products = (extra as any[] | undefined) ?? []
      if (products.length === 0) return null
      const bundle = section.type === 'bundle_spotlight'
      const backInStock = tr('wishlist.backInStock')
      return (
        <ProductRowSection
          title={section.title ?? (bundle ? tr('home.bundles.title') : backInStock)}
          eyebrow={section.eyebrow ?? (bundle ? tr('home.bundles.eyebrow') : tr('home.restocked'))}
          products={products}
          gstEnabled={data.gstEnabled}
          viewAllHref={safeHref(section.cta_url) ?? ''}
          viewAllLabel={section.cta_label ?? tc('viewAll')}
          carousel={carousel}
          badgeFor={bundle ? p => (p.is_bundle ? tr('home.bundles.badge') : null) : () => backInStock}
          portal={portal}
          {...ROW_STYLES[bundle ? 1 : 2]}
        />
      )
    }

    case 'blog_teaser': {
      const items = (tiles<BlogTeaserItem>(cfg.items, ['title', 'excerpt', 'url', 'imageUrl']) ?? [])
        .map(i => ({ ...i, url: safeHref(i.url) ?? '', imageUrl: safeHref(i.imageUrl) ?? '', video: clip(i.video) }))
        .filter(i => i.title.trim() && i.url)
      if (items.length === 0) return null
      return (
        <BlogTeaser
          items={items}
          eyebrow={section.eyebrow}
          title={section.title}
          ctaLabel={section.cta_label}
          ctaUrl={safeHref(section.cta_url)}
          aspect={aspect}
        />
      )
    }

    case 'social_strip': {
      const items = (tiles<SocialStripItem>(cfg.items, ['imageUrl', 'url', 'caption']) ?? [])
        .map(i => ({ ...i, url: safeHref(i.url) ?? '', imageUrl: safeHref(i.imageUrl) ?? '', video: clip(i.video) }))
        .filter(i => i.url && i.imageUrl)
      if (items.length === 0) return null
      return (
        <SocialStrip
          items={items}
          eyebrow={section.eyebrow}
          title={section.title}
          ctaLabel={section.cta_label}
          ctaUrl={safeHref(section.cta_url)}
        />
      )
    }

    case 'value_stats': {
      const stats = (extra as ValueStat[] | undefined) ?? []
      if (stats.length === 0) return null
      return <ValueStats stats={stats} eyebrow={section.eyebrow} title={section.title} />
    }

    case 'motion_hero': {
      const slides = motionHeroSlides(section)
      if (slides.length === 0) return null
      return <MotionHero slides={slides} intervalMs={motionHeroIntervalMs(section)} aspect={aspect} sides={sides} />
    }

    case 'stories': {
      const groups = storyGroups(section)
      if (groups.length === 0) return null
      return <Stories groups={groups} eyebrow={section.eyebrow} title={section.title} />
    }

    case 'product_spotlight': {
      const spot = extra as SpotlightData | null | undefined
      if (!spot?.product) return null
      const { headline, callouts } = spotlightConfig(section)
      return (
        <ProductSpotlight
          product={cardPropsFor([spot.product], data.gstEnabled)[0]}
          headline={headline}
          callouts={callouts}
          eyebrow={section.eyebrow}
          ctaLabel={section.cta_label}
        />
      )
    }

    case 'rewards_game': {
      const game = rewardsGamePublic(section)
      if (!game) return null
      return <RewardsGame game={game} eyebrow={section.eyebrow} title={section.title} ctaLabel={section.cta_label} />
    }

    case 'slides': {
      const slides = extra as SlidesData | undefined
      if (!slides?.slides.length) return null
      return <SlidesSection data={slides} eyebrow={section.eyebrow} title={section.title} />
    }

    // The business's own data; they load on the client through BusinessHomeProvider.
    case 'business_reorder':
    case 'business_offers':
      return <BusinessProducts section={toBusinessSection(section)} />

    case 'business_quotes':
      return <BusinessQuotes section={toBusinessSection(section)} />

    case 'business_account':
      return <BusinessAccount section={toBusinessSection(section)} />

    default:
      // Site Builder content blocks (text, image banner, questions…) on a home page.
      if (section.type === ('composed' as typeof section.type))
        return <ComposedBlock props={(section.config ?? {}) as Record<string, unknown>} data={extra as ComposedData | undefined} />
      if (section.type === ('code_section' as typeof section.type))
        return <CodeSection section={(section.config as { compiled?: CompiledSection | null } | null)?.compiled} page="home" preview={preview} />
      return isContentBlock(section.type) ? <ContentBlock block={{ id: section.id, type: section.type, v: 1, props: (section.config ?? {}) as Record<string, unknown> }} /> : null
  }
}
