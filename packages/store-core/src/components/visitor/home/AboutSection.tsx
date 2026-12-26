import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import StoreMedia from '@/components/visitor/media/StoreMedia'
import { responsiveImg } from '@/lib/shared/image-url'
import { ABOUT_STAT_KEYS, copyDefaultsFor, defaultAboutCopy } from '@/lib/catalog/homepage-sections'

// The built-in figures' labels (the data layer translates them already; a caller passing the raw ones still gets
// them translated); the store's own show as written.
const STAT_LABELS = new Map(Object.entries(ABOUT_STAT_KEYS))

interface AboutSectionProps {
  aboutCopy: string
  stats: { value: string; label: string }[]
  storeName: string
  title?: string | null
  eyebrow?: string | null
  body?: string | null
  imageUrl?: string | null
  /** MP4/WebM over the image, its poster. */
  video?: string | null
  ctaLabel?: string | null
  ctaUrl?: string | null
  /** false: a store other than the flagship, which gets neutral copy and no stock picture. */
  flagshipCopy?: boolean
}

export default function AboutSection({
  aboutCopy,
  stats,
  storeName,
  title,
  eyebrow,
  body,
  imageUrl,
  video,
  ctaLabel,
  ctaUrl,
  flagshipCopy = true,
}: AboutSectionProps) {
  const t = useTranslations('storefront')
  const COPY = copyDefaultsFor('about', flagshipCopy)
  const image = imageUrl || COPY.imageUrl
  // The default story arrives already filled in by the data, so only that exact line is translated.
  const story = aboutCopy === defaultAboutCopy('', storeName) ? t('home.about.story', { storeName }) : aboutCopy
  const text = body || (flagshipCopy ? t('home.about.body') : null)
  return (
    <section className="py-12 md:py-20 bg-surface">
      <div className="container mx-auto px-4">
        <div className={image || video ? 'grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-20 items-center' : 'max-w-3xl'}>
          {(image || video) && (
          <div className="ui-card relative rounded-2xl overflow-hidden shadow-2xl">
            <StoreMedia image={image} video={video} className="absolute inset-0 h-full w-full object-cover">
              <img
                {...responsiveImg(image ?? '', '(min-width: 768px) 50vw, 100vw')}
                alt={t('home.about.teamAlt', { storeName })}
                className="w-full h-56 sm:h-80 md:h-[440px] object-cover"
              />
            </StoreMedia>
            <div className="absolute inset-0 bg-gradient-to-t from-secondary-900/60 via-transparent to-transparent" />
            <div className="absolute bottom-4 start-4 end-4 flex gap-3">
              {stats.map((s, i) => (
                <div
                  key={i}
                  // theme-exempt: white glass tile over the photo
                  className="bg-white/10 backdrop-blur-md rounded-xl px-4 py-3 border border-white/15 flex-1"
                >
                  <p className="text-white font-black text-2xl">{s.value}</p>
                  <p className="text-white/60 text-xs font-semibold mt-0.5">
                    {/* i18n-keys: storefront.home.about.* */}
                    {STAT_LABELS.has(s.label) ? t(`home.about.${STAT_LABELS.get(s.label)}`) : s.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
          )}

          <div className="space-y-5">
            <div>
              <p className="text-primary-500 text-[10px] font-black uppercase tracking-[0.2em] mb-2">
                {eyebrow || (flagshipCopy ? t('home.about.eyebrow') : t('home.about.tenantEyebrow'))}
              </p>
              <h2 className="ui-heading text-2xl md:text-5xl font-black text-foreground leading-tight text-balance">
                {title || (flagshipCopy ? t('home.about.title') : t('home.about.tenantTitle'))}
              </h2>
            </div>
            <p className="text-sm md:text-base text-foreground-secondary leading-relaxed">{story}</p>
            {text && <p className="text-sm md:text-base text-foreground-secondary leading-relaxed">{text}</p>}

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href={ctaUrl || COPY.ctaUrl || '/about'}
                className="ui-btn inline-flex items-center gap-2 bg-primary-500 hover:bg-primary-600 text-white px-6 py-3 rounded-xl font-bold transition-all text-sm shadow-lg shadow-primary-500/20"
              >
                {ctaLabel || (flagshipCopy ? t('home.learnMore') : t('home.about.tenantCta'))}
                <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
              <Link
                href="/products"
                className="ui-btn inline-flex items-center gap-2 border border-border-default hover:border-primary-400 text-foreground px-6 py-3 rounded-xl font-bold transition-all text-sm"
              >
                {t('listing.browseProducts')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
