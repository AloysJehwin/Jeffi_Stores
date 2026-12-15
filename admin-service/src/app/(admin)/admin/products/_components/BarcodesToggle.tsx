'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Barcode } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import CatalogBarcodesPanel from '@/components/admin/barcodes/CatalogBarcodesPanel'

// Icon-only in the list's filter row; the catalogue barcodes open in a dialog (nothing renders on the page itself).
// The panel mounts only while open, so its 5 s run polling stops when the dialog closes.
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
        aria-label={label}
        title={label}
        className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
      >
        <Barcode className="h-4 w-4" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} size="xl" title={label} description={t('barcodes.description')}>
        <CatalogBarcodesPanel />
      </Dialog>
    </>
  )
}
