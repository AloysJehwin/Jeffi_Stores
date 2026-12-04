'use client'

import type { ReactNode } from 'react'
import DesktopOnlyNotice from './DesktopOnlyNotice'

interface MobileEditBlockProps {
  children: ReactNode
  message?: ReactNode
}

/** A whole page that is not offered below md. */
export default function MobileEditBlock({ children, message }: MobileEditBlockProps) {
  return (
    <>
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 md:hidden">
        <DesktopOnlyNotice back message={message} />
      </div>

      <div className="hidden md:block">{children}</div>
    </>
  )
}
