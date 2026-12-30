import { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

export function BrowserFrame({
  src,
  alt,
  caption,
  className = '',
  corner = 'rounded-2xl sm:rounded-3xl',
  children,
}: {
  src?: string
  alt: string
  caption: string
  className?: string
  /** The work pages take the smaller one (infra/docs/ECOM_PORTAL_SHAPES.md). */
  corner?: string
  children?: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  return (
    <figure className={`${corner} overflow-hidden org-chrome border border-border-secondary shadow-xl shadow-black/[0.08] ${className}`}>
      <div className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 h-10 sm:h-14">
        <span className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0 rounded-full" style={{ background: 'var(--org-burgundy)' }} />
        <span className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0 rounded-full" style={{ background: 'var(--org-gold)' }} />
        <span className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0 rounded-full" style={{ background: 'var(--org-sage-deep)', opacity: 0.6 }} />
        <span className="ms-2 sm:ms-3 min-w-0 flex-1 max-w-[340px] truncate rounded-full bg-surface-elevated px-3 sm:px-4 py-1 sm:py-1.5 text-[11px] sm:text-xs font-mono text-foreground-secondary">
          {caption}
        </span>
      </div>
      {children ? (
        <div className="overflow-hidden org-frame rounded-t-[1.1rem] sm:rounded-t-[1.75rem]">{children}</div>
      ) : src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="w-full block aspect-[16/9] object-cover object-top" />
      ) : (
        <div className="aspect-[16/10] flex flex-col items-center justify-center org-frame text-foreground-muted gap-3">
          <span className="text-xs font-medium">{alt}</span>
          <span className="text-[10px] uppercase tracking-widest opacity-60">{t('site.screenshotComing')}</span>
        </div>
      )}
    </figure>
  )
}
