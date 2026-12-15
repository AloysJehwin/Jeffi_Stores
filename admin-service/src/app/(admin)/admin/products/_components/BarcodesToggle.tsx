'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Barcode } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import CatalogBarcodesPanel from '@/components/admin/barcodes/CatalogBarcodesPanel'

// The catalogue barcodes: an icon in the list's filter row opens them in a dialog.
export function BarcodesButton() {
  const t = useTranslations('admin.commerce')
  const [open, setOpen] = useState(false)
  const label = t('barcodes.title')
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
      >
        <Barcode className="h-4 w-4" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={label} size="xl">
        {open && <CatalogBarcodesPanel />}
      </Dialog>
    </>
  )
}
