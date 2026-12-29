'use client'

import { useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, Copy, RotateCw } from 'lucide-react'
import Ltr from '@/components/ui/Ltr'

export type FaultScreenTexts = {
  title: string
  body: string
  retry: string
  back: string
  /** The words before the reference ("Reference"). */
  reference: string
  copy: string
  copied: string
}

const APP_ROOTS = ['/admin', '/business', '/controller', '/ecom', '/certportal', '/staff', '/vault']

/** Where Back goes when there is no page before: the start of the app the path belongs to. */
export function homeFor(pathname: string): string {
  return APP_ROOTS.find(root => pathname === root || pathname.startsWith(`${root}/`)) ?? '/'
}

export function goBack(): void {
  if (window.history.length > 1) window.history.back()
  else window.location.assign(homeFor(window.location.pathname))
}

/** The friendly page for a fault: what happened in plain words, Try again, Back, and the reference small underneath. */
export default function FaultScreen({ texts, reference, onRetry, onBack = goBack }: { texts: FaultScreenTexts; reference?: string; onRetry: () => void; onBack?: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    if (!reference) return
    void navigator.clipboard?.writeText(reference).then(() => setCopied(true), () => {})
  }
  return (
    <div role="alert" className="flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="ui-card w-full max-w-md rounded-xl border border-border-default bg-surface-elevated p-6 text-center max-md:p-4">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" aria-hidden />
        <h1 className="ui-heading mt-3 text-lg font-semibold text-foreground">{texts.title}</h1>
        <p className="mt-1.5 text-sm text-foreground-secondary">{texts.body}</p>
        {/* On phones the two share the width, Try again last (globals.css .button-row). */}
        <div className="button-row mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={onRetry} className="ui-btn control-md bg-accent-500 font-medium text-white hover:bg-accent-600 max-md:order-last">
            <RotateCw className="h-4 w-4" aria-hidden />
            {texts.retry}
          </button>
          <button type="button" onClick={onBack} className="ui-btn control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {texts.back}
          </button>
        </div>
        {reference && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-foreground-muted">
            <span>{texts.reference}</span>
            <Ltr className="font-mono">{reference}</Ltr>
            <button
              type="button"
              onClick={copy}
              aria-label={copied ? texts.copied : texts.copy}
              title={copied ? texts.copied : texts.copy}
              className="hit-44 relative rounded p-1 hover:text-foreground"
            >
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            </button>
          </p>
        )}
      </div>
    </div>
  )
}
