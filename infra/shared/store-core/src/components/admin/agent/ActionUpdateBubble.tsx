'use client'

import { useTranslations } from 'next-intl'
import { AlertTriangle, CheckCircle, XCircle } from 'lucide-react'
import { parseActionUpdate } from '@/lib/admin-agent/action-update'

// The note the panel sent the assistant after the admin approved or rejected action cards: shown as what
// happened to each change, not as something the admin typed.

export default function ActionUpdateBubble({ text }: { text: string }) {
  const t = useTranslations('admin.core')
  const items = parseActionUpdate(text) ?? []
  return (
    <div className="flex justify-end">
      <div
        className="max-w-[85%] rounded-lg border border-border-default bg-surface px-2.5 py-1.5 text-xs text-foreground-muted"
        title={t('agent.update.hint')}
      >
        <p className="text-[10px] font-semibold uppercase tracking-wide">{t('agent.update.title')}</p>
        {items.length > 0 && (
          <ul className="mt-1 space-y-1">
            {items.map((it, i) => {
              const state = !it.ok ? 'failed' : it.decision === 'reject' ? 'rejected' : 'approved'
              const Icon = state === 'failed' ? AlertTriangle : state === 'rejected' ? XCircle : CheckCircle
              const tone = state === 'failed' ? 'text-red-500' : state === 'rejected' ? 'text-foreground-muted' : 'text-green-600 dark:text-green-400'
              return (
                <li key={it.id || i} className="flex items-start gap-1.5">
                  <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-medium text-foreground">{t(`agent.update.${state}`)}</span> {it.summary}
                    {it.result && <span className="block opacity-80">{it.result}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
