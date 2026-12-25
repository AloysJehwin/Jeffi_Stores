'use client'

import { Download } from 'lucide-react'
import { TickSwap, useFlash } from '../api-keys/CopyButton'

/** The PDF link, ticking once it has been opened. */
export default function PdfLink({ href, className }: { href: string; className: string }) {
  const [done, flash] = useFlash()
  return (
    <a href={href} target="_blank" rel="noreferrer" onClick={flash} className={`${className} max-md:relative max-md:hit-44`}>
      <TickSwap done={done} icon={Download} />PDF
    </a>
  )
}
