'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import DesktopOnlyNotice from './DesktopOnlyNotice'
import { CurrentPageIcon } from './kit/page-icon'
import { headerH1, headerMedia, headerRow, headerText, headerTitle } from './kit/header-layout'

interface MobileEditBlockProps {
  children: ReactNode
  message?: ReactNode
}

/** A whole page that is not offered below md. Phones keep the page order (infra/docs/MOBILE_UI.md): the header line with the
 * page's icon and the notice's title, then the notice. */
export default function MobileEditBlock({ children, message }: MobileEditBlockProps) {
  const t = useTranslations('admin.kit')
  return (
    <>
      <div className="space-y-4 p-4 md:hidden">
        <header className={headerRow}>
          <div className={headerTitle()}>
            <span className={headerMedia}>
              <CurrentPageIcon />
            </span>
            <div className={headerText}>
              <h1 className={headerH1}>{t('layout.desktopTitle')}</h1>
            </div>
          </div>
        </header>
        <DesktopOnlyNotice back title={null} message={message} />
      </div>

      <div className="hidden md:block">{children}</div>
    </>
  )
}
