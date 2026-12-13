'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { FilePlus, Link2, Star, BadgeCheck, ImageIcon } from 'lucide-react'
import { type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, Mini, Num, Press, Rise, Typed, useFilm } from './motion-b'

export default function ReviewFormsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.reviewForms.stepCreate'), icon: FilePlus },
    { id: 'share', label: t('apps.demos.reviewForms.stepShare'), icon: Link2 },
    { id: 'submit', label: t('apps.demos.reviewForms.stepSubmit'), icon: Star },
    { id: 'approve', label: t('apps.demos.reviewForms.stepApprove'), icon: BadgeCheck },
  ]
  const film = useFilm(STEPS, [4, 3, 4, 4])
  const b = film.beat
  const kinds = [
    { id: 'google', label: t('apps.demos.reviewForms.kindGoogle'), text: t('apps.demos.reviewForms.kindGoogleText') },
    { id: 'feedback', label: t('apps.demos.reviewForms.kindFeedback'), text: '' },
    { id: 'testimonial', label: t('apps.demos.reviewForms.kindTestimonial'), text: '' },
  ]
  const title = t('apps.demos.reviewForms.formTitle')
  return (
    <Film film={film} caption={t('apps.demos.reviewForms.caption')}>
      {film.step === 'create' && (
        <>
          <div className="flex flex-wrap gap-2">
            {kinds.map((k, i) => (
              <span key={k.id} className={clsx('max-w-full truncate rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-500', i === 0 && b >= 1 ? 'org-burgundy-bg' : 'bg-surface-elevated')}>{k.label}</span>
            ))}
          </div>
          <Rise show={b >= 1}><p className="text-sm text-foreground-secondary">{kinds[0].text}</p></Rise>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.reviewForms.titleLabel')}</p>
            <p className="break-words text-sm font-semibold"><Typed text={title} on={b >= 2} /></p>
          </div>
          <Rise show={b >= 3} className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.reviewForms.rewardCoupon')}</p>
            <p className="font-mono text-sm">THANKS10</p>
          </Rise>
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.reviewForms.active')}</Chip></Rise>
        </>
      )}

      {film.step === 'share' && (
        <>
          <h3 className="break-words font-display text-lg font-black">{title}</h3>
          <Rise show={b >= 1} className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.reviewForms.shareable')}</p>
            <p className="truncate font-mono text-sm">novashop.in/google-review</p>
          </Rise>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.reviewForms.copyLink')} doneLabel={t('apps.demos.reviewForms.linkCopied')} onClick={film.finish} />
          <Rise show={b >= 3} y={6}><Chip tone="neutral">{t('apps.demos.reviewForms.views', { count: 128 })}</Chip></Rise>
        </>
      )}

      {film.step === 'submit' && (
        <div className="mx-auto w-full max-w-xs space-y-3 rounded-2xl p-4 org-sand">
          <p className="break-words text-center text-sm font-bold">{title}</p>
          <div aria-hidden className="flex justify-center gap-1">
            {Array.from({ length: 5 }, (_, i) => <Star key={i} className={clsx('h-6 w-6 transition-colors duration-500', b >= 1 ? 'fill-[var(--org-gold)] text-[var(--org-gold)]' : 'text-foreground-muted')} />)}
          </div>
          <Rise show={b >= 2} className="flex items-center gap-2 rounded-xl bg-surface-elevated px-3 py-2">
            <ImageIcon aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" />
            <span className="truncate text-xs">{t('apps.demos.reviewForms.screenshot')}</span>
          </Rise>
          <div className="flex justify-center"><Press pressed={b >= 3} done={b >= 4} label={t('apps.demos.reviewForms.submit')} doneLabel={t('apps.demos.reviewForms.submitted')} onClick={film.finish} /></div>
        </div>
      )}

      {film.step === 'approve' && (
        <>
          <div className={clsx(CARD, 'flex items-center gap-3')}>
            <Avatar name="Ananya Iyer" tone={2} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">Ananya Iyer</p>
              <p className="truncate text-xs text-foreground-muted">{title}</p>
            </div>
            <Chip side tone={b >= 2 ? 'ok' : 'warn'}>{b >= 2 ? t('apps.words.approved') : t('apps.words.pending')}</Chip>
          </div>
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.reviewForms.reward', { code: 'THANKS10' })}</p></Rise>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.demos.reviewForms.conversion')} value={<Num on={b >= 4} value={18} format="percent" />} />
            <Mini label={t('apps.demos.reviewForms.couponsIssued')} value={<Num on={b >= 4} value={22} format="number" />} accent />
          </div>
        </>
      )}
    </Film>
  )
}
