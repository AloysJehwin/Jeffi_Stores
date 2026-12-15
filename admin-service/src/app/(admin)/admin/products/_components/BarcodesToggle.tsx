'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Barcode } from 'lucide-react'
import CatalogBarcodesPanel from '@/components/admin/barcodes/CatalogBarcodesPanel'

// The catalogue barcodes panel: an icon in the list's filter row opens it above the table.
const Ctx = createContext<{ open: boolean; toggle: () => void } | null>(null)

export function BarcodesProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <Ctx.Provider value={{ open, toggle: () => setOpen(o => !o) }}>{children}</Ctx.Provider>
}

export function BarcodesButton() {
  const t = useTranslations('admin.commerce')
  const ctx = useContext(Ctx)
  if (!ctx) return null
  const label = t('barcodes.title')
  return (
    <button
      type="button"
      onClick={ctx.toggle}
      aria-expanded={ctx.open}
      aria-label={label}
      title={label}
      className={`control-md control-icon shrink-0 border ${ctx.open ? 'border-accent-500/50 bg-accent-500/5 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground'}`}
    >
      <Barcode className="h-4 w-4" />
    </button>
  )
}

export function BarcodesPanel() {
  const ctx = useContext(Ctx)
  return ctx?.open ? <CatalogBarcodesPanel /> : null
}
