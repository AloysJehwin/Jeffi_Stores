'use client'

import { useTranslations } from 'next-intl'
import { motion, AnimatePresence } from 'motion/react'
import clsx from 'clsx'
import { Link2, ImagePlus, CalendarClock, Heart } from 'lucide-react'
import ProductArt from '@controller/app/(ecom)/ecom/_demo/ProductArt'
import { useSampleDate, rs, type DemoStep } from './kit'
import { CARD, EASE, Chip, Film, Mini, Num, Press, Rise, TickRow, Typed, Week, useFilm } from './motion-b'

export default function SocialDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'connect', label: t('apps.demos.social.stepConnect'), icon: Link2 },
    { id: 'post', label: t('apps.demos.social.stepPost'), icon: ImagePlus },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'engage', label: t('apps.demos.social.stepEngage'), icon: Heart },
  ]
  const film = useFilm(STEPS, [3, 3, 4, 3])
  const b = film.beat
  const postText = t('apps.demos.social.postText', { product: 'Wireless Headphones', price: rs(2499) })
  // oldest first: each beat one more lands on top
  const posts = [
    { id: 'mugs', category: 'Kitchen', text: t('apps.demos.social.feedMugs'), likes: 212 },
    { id: 'linen', category: 'Home', text: t('apps.demos.social.feedLinen'), likes: 305 },
    { id: 'audio', category: 'Electronics', text: postText, likes: 612 },
  ]
  return (
    <Film film={film} caption={t('apps.demos.social.caption')}>
      {film.step === 'connect' && (
        <>
          <h3 className="font-display text-xl font-black">{t('apps.demos.social.connectTitle')}</h3>
          <p className="text-xs text-foreground-secondary sm:text-sm">{t('apps.demos.social.connectCopy')}</p>
          {['Instagram', 'Facebook'].map((name, i) => (
            <TickRow key={name} state={b >= i + 2 ? 'done' : b >= 1 ? 'busy' : 'todo'}>{name}</TickRow>
          ))}
          <Press pressed={b >= 1} done={b >= 3} label={t('apps.demos.social.connect')} doneLabel={t('apps.demos.social.connected')} onClick={film.finish} />
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.social.pageTag', { handle: '@novashop', name: 'Nova Shop' })}</Chip></Rise>
        </>
      )}

      {film.step === 'post' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid place-items-center rounded-2xl py-1 org-blush sm:py-8">
            <ProductArt category="Electronics" className="h-16 w-16 sm:h-32 sm:w-32" />
          </div>
          <div className="min-w-0 space-y-2">
            <div className={CARD}>
              <p className="text-[11px] text-foreground-muted">{t('apps.demos.social.postCaption')}</p>
              <p className="text-sm"><Typed text={postText} on={b >= 1} /></p>
            </div>
            <Rise show={b >= 2} className={CARD}>
              <p className="text-[11px] text-foreground-muted">{t('apps.demos.social.link')}</p>
              <p className="truncate font-mono text-xs" title="/products/wireless-headphones">/products/wireless-headphones</p>
            </Rise>
            <Rise show={b >= 3}>
              <p className="mb-1 text-[11px] text-foreground-muted">{t('apps.demos.social.hashtags')}</p>
              <div className="flex flex-wrap gap-1.5">
                {['#novashop', '#audio'].map(tag => <span key={tag} className="rounded-full px-2.5 py-1 text-xs font-semibold org-amber-soft">{tag}</span>)}
              </div>
            </Rise>
          </div>
        </div>
      )}

      {film.step === 'schedule' && (
        <>
          <h3 className="font-display text-xl font-black">{t('apps.demos.social.postBoth')}</h3>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.social.bestTime')}</p>
          <Week day={i => ({
            className: i === 5 && b >= 1 ? 'org-blush ecom-accent-text' : 'bg-surface-elevated',
            below: i === 5 ? (
              <Rise show={b >= 2} y={-24} className="flex max-w-full flex-col items-center gap-1">
                <span className="grid h-8 w-8 place-items-center rounded-lg org-accent-bg"><ImagePlus aria-hidden className="h-4 w-4" /></span>
                <span className="text-[10px] tabular-nums">19:00</span>
              </Rise>
            ) : undefined,
          })} />
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.social.scheduleAt', { when: `${sampleDate(10, 12, { weekday: 'short' })} 19:00` })} doneLabel={t('apps.words.scheduled')} onClick={film.finish} />
          <Rise show={b >= 4} y={6}><Chip tone="ok">Instagram + Facebook</Chip></Rise>
        </>
      )}

      {film.step === 'engage' && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Mini label={t('apps.demos.social.reach')} value={<><Num on={b >= 1} value={8.4} format="number" decimals={1} />k</>} />
            <Mini label={t('apps.demos.social.likes')} value={<Num on={b >= 1} value={612} format="number" />} accent />
            <Mini label={t('apps.demos.social.clicks')} value={<Num on={b >= 2} value={233} format="number" />} />
            <Mini label={t('apps.words.orders')} value={<Num on={b >= 3} value={14} format="number" />} />
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-hidden">
            <AnimatePresence initial={false}>
              {posts.slice(0, b).reverse().map(p => (
                <motion.div key={p.id} layout initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className={clsx(CARD, 'flex items-center gap-3')}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl org-blush"><ProductArt category={p.category} className="h-8 w-8" /></span>
                  <span className="line-clamp-2 min-w-0 flex-1 break-words text-xs" title={p.text}>{p.text}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums"><Heart aria-hidden className="h-3.5 w-3.5 ecom-accent-text" />{p.likes}</span>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </>
      )}
    </Film>
  )
}
