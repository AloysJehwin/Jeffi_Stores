'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { ArrowRight } from 'lucide-react'
import { arrowStep } from '@/lib/shared/reading-direction'
import { motion, useMotionValue, useMotionValueEvent, type MotionValue } from 'motion/react'
import StoreImage from '@/components/visitor/StoreImage'
import StoreMedia, { useCanPlayVideo } from '@/components/visitor/media/StoreMedia'
import { SlideArrows, SlideProgress } from '@/components/visitor/slides/SlideControls'
import { bannerShape } from '@/components/visitor/slides/PromoCard'
import BannerSides from '@/components/visitor/home/BannerSides'
import { useAutoplay } from '@/components/visitor/slides/useAutoplay'
import { useSwipe } from '@/components/visitor/slides/useSwipe'
import {
  FADE_S,
  KEN_BURNS,
  RevealWords,
  headlineVariants,
  riseVariants,
  usePointerParallax,
} from '@/components/visitor/slides/slide-motion'
import type { FgFrame, MotionHeroSlide, SectionSides } from '@/lib/catalog/homepage-sections'

const FG_FRAME_CLASS: Record<FgFrame, string> = {
  // theme-exempt: frame over the photo; its corner has an md: variant and its shadow and ring are black and white
  rounded: 'rounded-2xl md:rounded-3xl shadow-2xl shadow-black/60 ring-1 ring-white/15',
  fade: '',
  none: 'drop-shadow-2xl',
}
// Feathers all four edges: two linear masks multiplied.
const FEATHER = 'transparent, #000 14%, #000 86%, transparent'
const STAGE =
  // theme-exempt: dark stage under the photo
  'ui-card relative isolate w-full touch-pan-y touch-pinch-zoom select-none overflow-hidden rounded-2xl bg-gray-950 text-white shadow-2xl'
const FG_FADE = {
  maskImage: `linear-gradient(to right, ${FEATHER}), linear-gradient(to bottom, ${FEATHER})`,
  WebkitMaskImage: `linear-gradient(to right, ${FEATHER}), linear-gradient(to bottom, ${FEATHER})`,
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
} as const

interface MotionHeroProps {
  slides: MotionHeroSlide[]
  /** How long a slide stays; also the length of its Ken Burns drift. */
  intervalMs: number
  /** Banner shape (width / height); unset keeps the viewport-based height. */
  aspect?: number | null
  /** Beside the banner when its shape narrows it. */
  sides?: SectionSides
}

export default function MotionHero({ slides, intervalMs, aspect, sides = 'plain' }: MotionHeroProps) {
  const t = useTranslations('storefront.home.hero')
  const count = slides.length
  const [active, setActive] = useState(0)

  const go = useCallback((n: number) => setActive(((n % count) + count) % count), [count])

  const swipe = useSwipe({ onSwipe: d => go(active + d) })
  // One clock drives the autoplay, the segment fill and the Ken Burns drift, so pausing stops all three.
  const { progress, reduced, bind } = useAutoplay({
    durationMs: intervalMs,
    resetKey: active,
    onComplete: () => {
      if (count > 1) go(active + 1)
    },
    paused: swipe.pressed,
  })

  // Pointer parallax for the foreground image.
  const parallax = usePointerParallax(reduced)

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    swipe.bind.onPointerMove(e)
    parallax.onPointerMove(e)
  }
  const onPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    bind.onPointerLeave(e)
    parallax.onPointerLeave(e)
  }

  if (count === 0) return null

  // A rounded card with the same inset as the business card (BusinessCta), not full bleed.
  return (
    <div className="px-3 pt-3 sm:px-6 md:px-8 md:pt-6">
      <BannerSides
        sides={aspect ? sides : 'plain'}
        image={slides[active].bgImage}
        aspect={aspect}
        prev={count > 1 ? { image: slides[(active - 1 + count) % count].bgImage, label: t('previous'), onSelect: () => go(active - 1) } : undefined}
        next={count > 1 ? { image: slides[(active + 1) % count].bgImage, label: t('next'), onSelect: () => go(active + 1) } : undefined}
      >
        <section
          aria-roledescription={t('carousel')}
          aria-label={t('label')}
          className={
            aspect
              ? `${STAGE} shape-box`
              // theme-exempt: dark stage under the photo
              : 'ui-card relative isolate h-[clamp(20rem,56svh,36rem)] w-full touch-pan-y touch-pinch-zoom select-none overflow-hidden rounded-2xl bg-gray-950 text-white shadow-2xl md:h-[clamp(26rem,64vh,46rem)]'
          }
          style={aspect ? bannerShape(aspect) : undefined}
          {...swipe.bind}
          {...bind}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={e => {
            const d = arrowStep(e.key, e.currentTarget)
            if (d) go(active + d)
          }}
        >
          {slides.map((slide, i) => (
            <Slide
              key={i}
              slide={slide}
              index={i}
              count={count}
              active={i === active}
              reduced={reduced}
              progress={progress}
              fgX={parallax.x}
              fgY={parallax.y}
            />
          ))}

          {count > 1 && (
            <>
              <SlideArrows onPrev={() => go(active - 1)} onNext={() => go(active + 1)} />
              <SlideProgress
                count={count}
                index={active}
                progress={progress}
                onSelect={go}
                label={i => t('goTo', { number: i + 1, title: slideTitle(slides[i]) ?? t('position', { number: i + 1, total: count }) })}
                className="absolute inset-x-0 bottom-0 z-30 flex gap-1.5 px-5 pb-5 sm:px-8 md:px-12 lg:px-16"
              />
            </>
          )}
        </section>
      </BannerSides>
    </div>
  )
}

const slideTitle = (s: MotionHeroSlide) => s.headline ?? s.eyebrow ?? s.ctaLabel

interface SlideProps {
  slide: MotionHeroSlide
  index: number
  count: number
  active: boolean
  reduced: boolean
  progress: MotionValue<number>
  fgX: MotionValue<number>
  fgY: MotionValue<number>
}

function Slide({ slide, index, count, active, reduced, progress, fgX, fgY }: SlideProps) {
  const t = useTranslations('storefront.home')
  // Follows the clock while active and freezes otherwise, so the outgoing image keeps its frame through the crossfade.
  const scale = useMotionValue(1)
  // No Ken Burns under a clip, so the frame doesn't jump when it starts.
  const [failed, setFailed] = useState(false)
  const still = useCanPlayVideo() && !!slide.bgVideo && !failed
  useMotionValueEvent(progress, 'change', v => {
    if (active) scale.set(reduced || still ? 1 : 1 + KEN_BURNS * v)
  })

  return (
    <motion.div
      role="group"
      aria-roledescription={t('hero.slide')}
      aria-label={t('hero.position', { number: index + 1, total: count })}
      aria-hidden={!active}
      className={`absolute inset-0 ${active ? 'z-10' : 'z-0'}`}
      initial={false}
      animate={{ opacity: active ? 1 : 0 }}
      transition={{ duration: reduced ? 0 : FADE_S, ease: 'easeInOut' }}
    >
      <motion.div className="absolute inset-0" style={{ scale }}>
        <StoreMedia
          image={slide.bgImage}
          video={slide.bgVideo}
          active={active}
          priority={index === 0}
          sizes="100vw"
          wrapperClassName="absolute inset-0"
          className="absolute inset-0 h-full w-full object-cover"
          onFail={() => setFailed(true)}
        />
      </motion.div>
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/10 md:bg-gradient-to-r md:from-black/80 md:via-black/40 md:to-black/5"
      />

      {slide.fgImage && (
        <motion.div
          className="absolute right-[4%] top-[6%] z-10 h-[44%] w-[56%] md:inset-y-[12%] md:right-[6%] md:h-auto md:w-[36%]"
          style={{ x: fgX, y: fgY }}
        >
          <motion.div
            className="h-full w-full"
            animate={{ y: [0, -8, 0] }}
            transition={reduced ? { duration: 0 } : { duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          >
            {/* The image hugs its own shape so a frame or fade follows its edges, not the box. */}
            <StoreImage
              src={slide.fgImage}
              alt={slideTitle(slide) ?? ''}
              priority={index === 0}
              sizes="(min-width: 768px) 36vw, 56vw"
              wrapperClassName={`relative flex h-full w-full justify-end md:items-center ${slide.fgFrame === 'none' ? 'items-end' : 'items-start'}`}
              className={`max-h-full max-w-full ${FG_FRAME_CLASS[slide.fgFrame]}`}
              imgStyle={slide.fgFrame === 'fade' ? FG_FADE : undefined}
            />
          </motion.div>
        </motion.div>
      )}

      <motion.div
        className="shape-short-tight shape-above-dots absolute inset-x-0 bottom-0 z-20 flex flex-col items-start gap-3 px-5 pb-14 pt-24 sm:px-8 md:inset-y-0 md:end-auto md:w-[58%] md:max-w-3xl md:justify-center md:px-12 md:pb-0 md:pt-0 lg:px-16"
        initial="hidden"
        animate={active ? 'show' : 'hidden'}
      >
        {slide.eyebrow && (
          <motion.p
            variants={riseVariants(reduced, 0)}
            className="shape-short-hide text-[10px] font-black uppercase tracking-[0.25em] text-white/70 sm:text-xs"
          >
            {slide.eyebrow}
          </motion.p>
        )}
        {slide.headline && (
          <motion.h1
            variants={headlineVariants(reduced)}
            className="ui-heading shape-short-title text-[clamp(2rem,6vw,4.5rem)] font-black leading-[0.95] tracking-tight"
          >
            <RevealWords text={slide.headline} reduced={reduced} />
          </motion.h1>
        )}
        {slide.sub && (
          <motion.p
            variants={riseVariants(reduced, 0.55)}
            className="shape-short-hide max-w-md text-sm leading-relaxed text-white/75 sm:text-base md:text-lg"
          >
            {slide.sub}
          </motion.p>
        )}
        {slide.url && (
          <motion.div variants={riseVariants(reduced, 0.7)}>
            <Link
              href={slide.url}
              tabIndex={active ? 0 : -1}
              // theme-exempt: white CTA pill over the dark photo scrim
              className="ui-btn shape-short-cta inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-bold text-gray-900 shadow-lg transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
            >
              {slide.ctaLabel ?? t('shopNow')}
              <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
            </Link>
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  )
}
