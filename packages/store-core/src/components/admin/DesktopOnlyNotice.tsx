'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronLeft, Monitor } from 'lucide-react'

interface Props {
  /** null leaves the heading out: the page's header line carries it (MobileEditBlock). */
  title?: string | null
  message?: ReactNode
  /** For a notice that is the whole page; one inside a page leaves it out. */
  back?: boolean
  /** Links or controls that still work on a phone. */
  children?: ReactNode
}

/** The one "open this on a computer" state. The caller decides when it shows (md:hidden or useIsMobile). */
export default function DesktopOnlyNotice({ title, message, back = false, children }: Props) {
  const t = useTranslations('admin.kit')
  const Heading = back ? 'h1' : 'h2'
  return (
    <div role="note" className="mx-auto w-full max-w-sm rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4 text-center shadow-sm">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-secondary text-foreground-muted">
        <Monitor className="h-6 w-6" aria-hidden />
      </div>
      {title !== null && <Heading className="text-lg font-bold text-foreground">{title === undefined ? t('layout.desktopTitle') : title}</Heading>}
      <p className={`${title === null ? '' : 'mt-2 '}text-sm text-foreground-muted`}>{message === undefined ? t('layout.desktopMessage') : message}</p>
      {(children || back) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {back && <BackButton />}
          {children}
        </div>
      )}
    </div>
  )
}

function BackButton() {
  const router = useRouter()
  const t = useTranslations('admin.kit')
  return (
    <button type="button" onClick={() => router.back()} className="inline-flex h-11 max-md:h-control items-center justify-center gap-1.5 rounded-lg bg-surface-secondary px-4 text-sm font-semibold text-foreground transition-colors hover:bg-border-default">
      <ChevronLeft className="h-4 w-4" aria-hidden />
      {t('layout.goBack')}
    </button>
  )
}
