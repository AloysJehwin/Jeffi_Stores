import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

/** "Billing ›" at the right of a card title, as on the admin dashboard. */
export function SectionLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-xs font-medium text-accent-600 transition-colors hover:text-accent-500 max-md:relative max-md:hit-44">
      {label} <ChevronRight className="h-3.5 w-3.5" />
    </Link>
  )
}
