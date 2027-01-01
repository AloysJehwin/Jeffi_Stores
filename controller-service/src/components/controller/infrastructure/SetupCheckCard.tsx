'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react'
import { ActionButton } from '@/components/admin/kit/actions'
import { useActionToast } from '@/components/admin/kit/toast'
import type { SetupCheck } from '@controller/lib/provisioning/setup-check'

/** "Can a new store be set up now?": asks for everything the setup needs, without building or paying for anything. */
export default function SetupCheckCard() {
  const t = useTranslations('controller.console')
  const toast = useActionToast()
  const [checks, setChecks] = useState<SetupCheck[] | null>(null)

  async function run() {
    const res = await fetch('/api/admin/ecom/infrastructure/setup-check', { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (!res?.ok || !Array.isArray(data?.checks)) return void toast.error(data?.error || t('infrastructure.setupCheck.failed'))
    setChecks(data.checks)
  }
  const wrong = checks?.filter(c => !c.ok).length ?? 0

  return (
    <section className="rounded-xl border border-border-default bg-surface-elevated">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t('infrastructure.setupCheck.title')}</h2>
          <p className="text-xs text-foreground-muted">
            {checks ? (wrong ? t('infrastructure.setupCheck.wrong', { count: wrong }) : t('infrastructure.setupCheck.ready')) : t('infrastructure.setupCheck.hint')}
          </p>
        </div>
        <ActionButton action={{ label: t('infrastructure.setupCheck.run'), icon: ClipboardCheck, onClick: run }} />
      </div>
      {checks && (
        <ul className="divide-y divide-border-default border-t border-border-default">
          {checks.map(c => (
            <li key={c.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              {c.ok ? <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" /> : <XCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />}
              <div className="min-w-0 flex-1">
                {/* i18n-keys: controller.console.infrastructure.setupCheck.items.* */}
                <p className="font-medium text-foreground">{t(`infrastructure.setupCheck.items.${c.id}`)}</p>
                <p className={`break-words text-xs ${c.ok ? 'text-foreground-muted' : 'text-red-600 dark:text-red-400'}`}>{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
