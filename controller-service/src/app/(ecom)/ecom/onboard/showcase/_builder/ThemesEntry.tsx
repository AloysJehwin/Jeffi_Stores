import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LayoutTemplate } from 'lucide-react'

// Where a Showcase can start from a ready-made theme instead of the AI. The themes come in a later step of this flow:
// pass them as children then; until there are any, this only says they are coming (nothing to pick yet).

export default function ThemesEntry({ children }: { children?: ReactNode }) {
  const t = useTranslations('controller.ecom')
  if (children) return <>{children}</>
  return (
    <div className="flex items-center gap-3 rounded-2xl max-md:rounded-xl border border-dashed border-border-default px-4 py-3 text-sm">
      <LayoutTemplate className="org-brown h-5 w-5 shrink-0" aria-hidden />
      <p className="min-w-0 text-foreground-secondary">
        {t.rich('showcase.themes.coming', { name: chunks => <span className="font-semibold text-foreground">{chunks}</span> })}
      </p>
    </div>
  )
}
