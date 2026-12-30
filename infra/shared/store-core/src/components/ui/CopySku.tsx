'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Copy } from 'lucide-react'

// Compact inline "copy SKU" button. Sits next to a displayed SKU value anywhere in
// the app (tables, cards, modals, labels). Renders nothing when there's no sku.
// Stops click propagation so it can live inside clickable rows/cards without
// triggering their navigation.
export default function CopySku({ sku, className = '' }: { sku?: string | null; className?: string }) {
  const [copied, setCopied] = useState(false)
  const t = useTranslations('ui.controls')
  if (!sku) return null

  async function handleCopy(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(String(sku))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API unavailable (e.g. insecure context) — silently ignore.
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? t('copied') : t('copySku', { sku })}
      aria-label={t('copySku', { sku })}
      className={`hit-44 relative inline-flex shrink-0 align-middle text-foreground-muted hover:text-accent-600 transition-colors ${className}`}
    >
      {copied ? (
        <Check aria-hidden className="w-3.5 h-3.5 text-green-500" />
      ) : (
        <Copy aria-hidden className="w-3.5 h-3.5" />
      )}
    </button>
  )
}
