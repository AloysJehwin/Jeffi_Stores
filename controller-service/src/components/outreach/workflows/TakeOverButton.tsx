'use client'

import { useCallback, useEffect, useState } from 'react'
import { PackagePlus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import type { TakeOverInfo } from '@controller/lib/outreach/workflows/take-over'
import { WF_API } from './types'

const unique = (xs: string[]) => [...new Set(xs)]

/** Shown when the template this workflow was made from has changed since: makes a draft from its new version. */
export default function TakeOverButton({ workflowId, disabled, draftRev, onDone }: { workflowId: string; disabled?: boolean; draftRev: number; onDone: () => Promise<void> | void }) {
  const tw = useTranslations('controller.workflows')
  const [info, setInfo] = useState<TakeOverInfo | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await api<TakeOverInfo>(`${WF_API}/${workflowId}/take-over`)
    setInfo(ok ? data : null)
  }, [workflowId])
  // Again after every save: the draft may have caught up with the template, or moved away from it.
  useEffect(() => void load(), [load, draftRev])

  const s = info?.summary
  if (!info?.template || !s || s.same) return null

  async function make() {
    setBusy(true)
    setError(null)
    const { ok, data } = await api(`${WF_API}/${workflowId}/take-over`, { method: 'POST', json: { rev: info?.rev ?? undefined } })
    setBusy(false)
    if (!ok) return setError(data.error || tw('takeOver.failed'))
    setOpen(false)
    await onDone()
  }

  const lists: [string, string[]][] = [
    [tw('takeOver.newSteps'), s.newSteps],
    [tw('takeOver.changedSteps'), unique(s.changedSteps.map(c => c.step))],
    [tw('takeOver.newInputs'), s.newInputs],
    [tw('takeOver.keptTexts'), unique(s.keptTexts.map(k => k.step))],
    [tw('takeOver.keptChoices'), unique(s.keptChoices.map(k => k.step))],
    [tw('takeOver.ownSteps'), s.ownSteps],
    [tw('takeOver.ownInputs'), s.ownInputs],
    [tw('takeOver.unreached'), s.unreached],
  ]

  return (
    <>
      <IconButton icon={PackagePlus} label={tw('takeOver.open')} disabled={disabled} onClick={() => setOpen(true)} />
      <Dialog
        open={open}
        onClose={() => !busy && setOpen(false)}
        size="lg"
        title={tw('takeOver.title', { name: info.template.name })}
        description={tw('takeOver.intro')}
        footer={
          <>
            <FormButton type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              {tw('takeOver.cancel')}
            </FormButton>
            <FormButton type="button" pending={busy} disabled={disabled} onClick={() => void make()}>
              {tw('takeOver.make')}
            </FormButton>
          </>
        }
      >
        <div className="space-y-3 break-words text-sm" data-testid="take-over">
          {lists
            .filter(([, xs]) => xs.length)
            .map(([title, xs]) => (
              <section key={title}>
                <p className="font-medium text-foreground">{title}</p>
                <p className="text-foreground-muted">{xs.join(', ')}</p>
              </section>
            ))}
          <p className="text-foreground-muted">{tw('takeOver.links', { added: s.linksAdded, removed: s.linksRemoved })}</p>
          {error && (
            <p className="text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    </>
  )
}
