import Link from 'next/link'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { Stagger, StaggerItem } from '../../../_ui/motion'

export interface QuickAction {
  href: string
  label: string
  hint: string
  icon: LucideIcon
}

export default function QuickActions({ title, items }: { title: string; items: QuickAction[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{title}</h2>
      <Stagger as="ul" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map(({ href, label, hint, icon: Icon }) => (
          <StaggerItem as="li" key={href} className="min-w-0">
            <Link href={href} className="ecom-lift ecom-focus group flex h-full items-center gap-3 rounded-2xl border border-border-default bg-surface-elevated p-4">
              <span aria-hidden className="org-rose org-burgundy-text grid h-11 w-11 shrink-0 place-items-center rounded-xl">
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-sm font-semibold text-foreground">{label}</span>
                <span className="block text-xs text-foreground-secondary">{hint}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-foreground-muted transition-transform group-hover:translate-x-1 rtl:group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden />
            </Link>
          </StaggerItem>
        ))}
      </Stagger>
    </nav>
  )
}
