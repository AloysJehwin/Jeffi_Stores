'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

export default function CopyLinkButton({ url }: { url: string }) {
  const t = useTranslations('admin.core')
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {}
  }

  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-secondary rounded-lg border border-border-default min-w-0">
      <span className="font-mono text-xs text-foreground-muted truncate flex-1 min-w-0">{url}</span>
      <button
        type="button"
        onClick={handleCopy}
        title={t('shell.copyLink')}
        aria-label={t('shell.copyLink')}
        className="shrink-0 text-foreground-muted hover:text-foreground transition-colors"
      >
        {copied ? (
          <svg
            className="w-3.5 h-3.5 text-green-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
            />
          </svg>
        )}
      </button>
    </div>
  )
}
