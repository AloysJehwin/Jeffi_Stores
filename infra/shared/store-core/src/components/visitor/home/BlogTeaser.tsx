import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { BookOpen } from 'lucide-react'
import StoreMedia from '@/components/visitor/media/StoreMedia'

export interface BlogTeaserItem {
  title: string
  excerpt: string
  url: string
  imageUrl: string
  /** MP4/WebM over the image, its poster. */
  video?: string
}

const isExternal = (url: string) => /^https?:\/\//i.test(url)
const IMAGE_BOX = 'relative bg-surface-secondary overflow-hidden'

interface BlogTeaserProps {
  items: BlogTeaserItem[]
  eyebrow?: string | null
  title?: string | null
  ctaLabel?: string | null
  ctaUrl?: string | null
  /** Article image shape (width / height); unset keeps 16:9. */
  aspect?: number | null
}

export default function BlogTeaser({ items, eyebrow, title, ctaLabel, ctaUrl, aspect }: BlogTeaserProps) {
  const t = useTranslations('storefront.home.blog')
  return (
    <section className="py-12 md:py-16 bg-surface">
      <div className="container mx-auto px-4">
        <div className="flex items-end justify-between mb-7 gap-4">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1">
              {eyebrow ?? t('eyebrow')}
            </p>
            <h2 className="ui-heading text-2xl md:text-4xl font-black text-foreground tracking-tight">{title ?? t('title')}</h2>
          </div>
          {ctaUrl && ctaLabel && (
            <Link
              href={ctaUrl}
              className="hidden sm:inline-flex text-sm text-accent-500 hover:text-accent-400 font-semibold shrink-0"
            >
              {ctaLabel}
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item, i) => (
            <Link
              key={`${item.url}-${i}`}
              href={item.url}
              {...(isExternal(item.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="ui-card group flex flex-col rounded-2xl border border-border-default bg-surface-elevated overflow-hidden hover:shadow-md hover:border-accent-300 transition-all"
            >
              <div
                className={aspect ? IMAGE_BOX : 'relative aspect-[16/9] bg-surface-secondary overflow-hidden'}
                style={aspect ? { aspectRatio: aspect } : undefined}
              >
                {item.imageUrl || item.video ? (
                  <StoreMedia
                    image={item.imageUrl}
                    video={item.video}
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    wrapperClassName="absolute inset-0"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <BookOpen className="w-10 h-10 text-foreground-muted" aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="flex-1 flex flex-col gap-2 p-5">
                <h3 className="ui-heading font-bold text-foreground group-hover:text-accent-600 transition-colors line-clamp-2">
                  {item.title}
                </h3>
                {item.excerpt && <p className="text-sm text-foreground-secondary line-clamp-3">{item.excerpt}</p>}
                <span className="mt-auto pt-2 text-sm font-semibold text-accent-500">{t('readMore')}</span>
              </div>
            </Link>
          ))}
        </div>
        {ctaUrl && ctaLabel && (
          <div className="sm:hidden text-center mt-6">
            <Link href={ctaUrl} className="text-sm text-accent-500 font-semibold">
              {ctaLabel}
            </Link>
          </div>
        )}
      </div>
    </section>
  )
}
