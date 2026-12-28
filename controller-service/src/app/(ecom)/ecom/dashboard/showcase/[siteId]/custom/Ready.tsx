'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, Undo2 } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { CustomView } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { Segmented } from '../../../../_ui'
import { ghostBtn, primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import { customPreviewUrl, type CustomAction } from './api'
import Changes from './Changes'
import DesignFrame, { type FrameKind } from './DesignFrame'

// A finished custom design next to the one the site has (before it is used) or had (after): use it, go back, use it
// again, set it aside unused; and the one round of changes.

export default function Ready({ siteId, tenantSlug, design, nowUrl, busy, onAct, onChanges }: {
  siteId: string
  tenantSlug: string
  design: CustomView
  /** The live site as visitors see it (owner's preview address), or null when it is not live. */
  nowUrl: string | null
  busy: CustomAction | null
  onAct: (action: 'use' | 'back' | 'drop') => void
  onChanges: (wishes: string[]) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const confirm = useConfirm()
  const [kind, setKind] = useState<FrameKind>('phone')
  const taken = design.stage === 'taken'
  // The page before this design: the live site itself until the design is used, else the page it had.
  const url = (old: boolean, frame = false) => (old && !taken && nowUrl ? nowUrl : customPreviewUrl(siteId, tenantSlug, old ? { old: true } : {}, frame))
  const spin = (a: CustomAction) => (busy === a ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null)

  async function act(action: 'use' | 'back' | 'drop') {
    const ask =
      action === 'use' ? { title: t('ready.useTitle'), message: t('ready.useMessage'), confirmLabel: t('ready.use') }
      : action === 'back' ? { title: t('ready.backTitle'), message: t('ready.backMessage'), confirmLabel: t('ready.back') }
      : { title: t('ready.dropTitle'), message: t('ready.dropMessage'), confirmLabel: t('ready.drop'), variant: 'danger' as const }
    if (await confirm(ask)) onAct(action)
  }

  const frame = (label: string, old: boolean, live: boolean) => (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{label}{live && <span className="ms-2 rounded-full org-gold-soft px-2 py-0.5 text-xs font-medium">{t('ready.onSite')}</span>}</p>
        <a href={url(old)} target="_blank" rel="noopener noreferrer" className={`${ghostBtn} px-2`}>
          {t('open')} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
        </a>
      </div>
      <DesignFrame src={url(old, true)} title={label} kind={kind} />
    </div>
  )

  return (
    <div className="space-y-5">
      <Card title={taken ? t('ready.takenHeading') : t('ready.heading')} zari={!taken}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-sm text-foreground-secondary">
            {taken ? (design.live === 'old' ? t('ready.liveOld') : t('ready.liveNew')) : t('ready.note')}
            {design.look && ` ${design.look.repaired ? t('ready.repaired', { count: design.look.repaired }) : t('ready.checked')}`}
          </p>
          <Segmented ariaLabel={t('frame.label')} value={kind} onChange={setKind} size="sm"
            options={[{ value: 'phone', label: t('frame.phone') }, { value: 'computer', label: t('frame.computer') }]} />
        </div>
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          {frame(t('ready.newDesign'), false, taken && design.live !== 'old')}
          {frame(taken ? t('ready.oldDesign') : t('ready.now'), true, !taken || design.live === 'old')}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default pt-5">
          {!taken && (
            <button type="button" onClick={() => act('drop')} disabled={!!busy} className={secondaryBtn}>
              {spin('drop')} {t('ready.drop')}
            </button>
          )}
          {taken && design.live !== 'old' ? (
            <button type="button" onClick={() => act('back')} disabled={!!busy} className={secondaryBtn}>
              {spin('back') ?? <Undo2 className="h-4 w-4" aria-hidden />} {t('ready.back')}
            </button>
          ) : (
            <button type="button" onClick={() => act('use')} disabled={!!busy} className={primaryBtn}>
              {spin('use')} {t('ready.use')}
            </button>
          )}
        </div>
      </Card>
      <Card title={t('changes.heading')}>
        <Changes left={design.changesLeft} asked={design.changes} problem={design.code === 'changes_failed' ? 'failed' : design.code === 'changes_unclear' ? 'unclear' : null} busy={busy === 'changes'} onSend={onChanges} />
      </Card>
    </div>
  )
}
