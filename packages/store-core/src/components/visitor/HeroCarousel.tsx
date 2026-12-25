'use client'

import { Fragment } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import Slides, { useSlide } from '@/components/visitor/slides/Slides'
import SlideImage from '@/components/visitor/slides/SlideImage'
import StoreMedia from '@/components/visitor/media/StoreMedia'

export interface HeroSlide {
  // New DB-backed shape
  id?: string
  title?: string
  subtitle?: string | null
  badge_text?: string | null
  badge_color?: string | null
  image_url?: string | null
  image_url_mobile?: string | null
  blurhash?: string | null
  blurhash_mobile?: string | null
  /** MP4/WebM over the desktop image, its poster. */
  video_url?: string | null
  href?: string
  // Legacy category-derived fields (fallback path)
  name?: string
  slug?: string
  /** The category's slug in the visitor's language; `slug` keys LEGACY_COPY. */
  link_slug?: string
  hero_image_mobile?: string | null
  hero_image_desktop?: string | null
}

// Legacy per-category copy — used only when a slide has no DB-provided badge/subtitle. Both are message keys.
// i18n-keys: storefront.home.hero.badges.*
// i18n-keys: storefront.home.hero.subtitles.*
const LEGACY_COPY: Record<string, { badge: string; badgeColor: string; subtitle: string }> = {
  fasteners: { badge: 'newArrivals', badgeColor: 'bg-primary-500', subtitle: 'fasteners' },
  'power-transmission': { badge: 'topPicks', badgeColor: 'bg-red-600', subtitle: 'powerTransmission' },
  'tools-equipment': { badge: 'bestSellers', badgeColor: 'bg-accent-500', subtitle: 'tools' },
  'welding-supplies': { badge: 'trustedQuality', badgeColor: 'bg-emerald-700', subtitle: 'welding' },
  'electrical-cables': { badge: 'inStock', badgeColor: 'bg-blue-600', subtitle: 'electrical' },
  'industrial-components': { badge: 'precisionParts', badgeColor: 'bg-purple-600', subtitle: 'components' },
  'material-handling': { badge: 'heavyDuty', badgeColor: 'bg-orange-700', subtitle: 'materialHandling' },
  abrasives: { badge: 'topPicks', badgeColor: 'bg-yellow-700', subtitle: 'abrasives' },
  'lubricants-chemicals': { badge: 'inStock', badgeColor: 'bg-teal-700', subtitle: 'lubricants' },
  'safety-equipment': { badge: 'staySafe', badgeColor: 'bg-rose-600', subtitle: 'safety' },
}

const PLACEHOLDER =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1440" height="640"%3E%3Crect width="100%25" height="100%25" fill="%230d0d0d"/%3E%3C/svg%3E'
const AUTO_ADVANCE_MS = 5000
const EDGE_MASK =
  '[-webkit-mask-image:linear-gradient(to_right,transparent_0%,#000_35%)] [mask-image:linear-gradient(to_right,transparent_0%,#000_35%)] rtl:[-webkit-mask-image:linear-gradient(to_left,transparent_0%,#000_35%)] rtl:[mask-image:linear-gradient(to_left,transparent_0%,#000_35%)]'

interface Props {
  slides: HeroSlide[]
}

interface Resolved {
  key: string
  href: string
  title: string
  subtitle: string
  badge: string
  badgeColor: string
  mobileImg: string
  desktopImg: string
  blurhash: string | null
  video: string | null
}

function resolveSlide(s: HeroSlide, i: number, t: ReturnType<typeof useTranslations>): Resolved {
  const legacy = s.slug ? LEGACY_COPY[s.slug] : undefined
  const title = s.title ?? s.name ?? t('shopNow')
  const badge = s.badge_text ?? (legacy ? t(`badges.${legacy.badge}`) : t('shopNow'))
  const badgeColor = s.badge_color ?? legacy?.badgeColor ?? 'bg-primary-500'
  const subtitle = s.subtitle ?? (legacy ? t(`subtitles.${legacy.subtitle}`) : '')
  const href = s.href ?? (s.slug ? `/categories/${encodeURIComponent(s.link_slug ?? s.slug)}` : '/products')
  const mobileImg = s.image_url_mobile ?? s.image_url ?? s.hero_image_mobile ?? PLACEHOLDER
  const desktopImg = s.image_url ?? s.image_url_mobile ?? s.hero_image_desktop ?? s.hero_image_mobile ?? PLACEHOLDER
  // Mirrors the desktop image's fallback chain: the canvas sits under the <picture>, whose
  // default <img> is the mobile source, so prefer whichever hash matches what renders first.
  const blurhash = s.blurhash_mobile || s.blurhash || null
  const video = s.video_url ?? null
  return {
    key: s.id ?? s.slug ?? String(i),
    href,
    title,
    subtitle,
    badge,
    badgeColor,
    mobileImg,
    desktopImg,
    blurhash,
    video,
  }
}

const MEDIA = `absolute end-0 top-0 bottom-0 h-full w-[62%] sm:w-[60%] ${EDGE_MASK}`

// Fade a slide's inner edge into the base instead of cutting it off; only the current slide's clip plays.
function Backdrop({ s }: { s: Resolved }) {
  const { current } = useSlide()
  return (
    <StoreMedia image={s.desktopImg} video={s.video} active={current} className={`${MEDIA} object-cover object-center`}>
      <SlideImage
        src={s.desktopImg}
        mobileSrc={s.mobileImg}
        blurhash={s.blurhash}
        breakpoint={1024}
        blurClassName={MEDIA}
        className={`${MEDIA} object-cover object-center`}
      />
    </StoreMedia>
  )
}

export default function HeroCarousel({ slides }: Props) {
  const t = useTranslations('storefront.home.hero')
  const th = useTranslations('storefront.home')
  if (!slides.length) return null

  return (
    <div className="bg-surface px-3 sm:px-6 md:px-8 pt-3 pb-0 md:pt-6 h-[clamp(20rem,60svh,32rem)] sm:h-[clamp(22rem,58svh,34rem)] lg:h-[clamp(24rem,56svh,38rem)]">
      {/* The card hook sits on a wrapper: Slides' own root carries the keyboard focus ring, a box-shadow the hook would replace. */}
      <div className="ui-card h-full w-full rounded-2xl shadow-2xl">
      <Slides
        layout="fade"
        ariaLabel={t('label')}
        autoplay={AUTO_ADVANCE_MS}
        className="relative w-full rounded-[inherit] overflow-hidden h-full select-none"
      >
        {slides.map((raw, i) => {
          const s = resolveSlide(raw, i, t)
          return (
            <Fragment key={s.key}>
              <Link href={s.href} className="absolute inset-0 z-10" aria-label={th('shopName', { name: s.title })} />

              {/* The image covers only the right ~60%, and the gradient below it is not fully
                  opaque everywhere. Without a solid base the near-white page background
                  (--color-surface #F9FAFB) bled through on the left as a grey haze, and the
                  boundary where that met the image read as a faint vertical line. */}
              <div className="absolute inset-0 bg-[#0d0d0d]">
                <Backdrop s={s} />
                <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-[#0d0d0d] from-35% via-[#0d0d0d]/80 via-60% to-transparent" />
                <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/30" />
              </div>

              <div className="relative z-10 h-full flex flex-col justify-start pt-10 sm:pt-12 md:pt-14 px-6 sm:px-12 md:px-16 pb-16 max-w-[55%] sm:max-w-[50%] pointer-events-none">
                {s.badge && (
                  <span
                    className={`ui-badge inline-block self-start ${s.badgeColor} text-white text-[10px] sm:text-xs font-black uppercase tracking-[0.15em] px-3 py-1.5 rounded mb-4 sm:mb-5`}
                  >
                    {s.badge}
                  </span>
                )}
                <h1 className="ui-heading font-black text-white leading-[0.9] tracking-tight whitespace-pre-line mb-3 sm:mb-4 text-[clamp(2rem,5vw,4rem)]">
                  {s.title.replace(' ', '\n')}
                </h1>
                {s.subtitle && (
                  <p className="text-white/80 text-xs sm:text-sm leading-relaxed max-w-[180px] sm:max-w-[260px]">
                    {s.subtitle}
                  </p>
                )}
              </div>
            </Fragment>
          )
        })}
      </Slides>
      </div>
    </div>
  )
}
