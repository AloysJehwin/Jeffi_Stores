'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, Monitor, Smartphone, Undo2 } from 'lucide-react'
import { ActionCorner } from '@/components/admin/kit/core'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { CustomView } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { Segmented } from '../../../../_ui'
import { ghostBtn, primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import { customPreviewUrl, type CustomAction } from './api'
import Changes from './Changes'
import DesignFrame, { type FrameKind } from './DesignFrame'

// A finished custom design next to the page the site shows now (before it is used, or while another design from the
// list is on it) or had before (after): use it, go back, use it again, set it aside unused; and the one round of
// changes. The main action stands under the status line; on a phone the rest waits behind "…" and the two designs take
// turns in one place (New / the other), the phone's picture first.

type Side = 'new' | 'old'
type Act = 'use' | 'back' | 'drop'

export default function Ready({ siteId, tenantSlug, design, nowUrl, busy, problem, changesProblem, onAct, onChanges }: {
  siteId: string
  tenantSlug: string
  design: CustomView
  /** The live site as visitors see it (owner's preview address), or null when it is not live. */
  nowUrl: string | null
  busy: CustomAction | null
  /** Why using, going back or setting aside did not happen. */
  problem?: ReactNode
  /** Why the changes were not sent. */
  changesProblem?: ReactNode
  onAct: (action: Act) => void
  onChanges: (wishes: string[]) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const confirm = useConfirm()
  const [kind, setKind] = useState<FrameKind>('phone')
  const [side, setSide] = useState<Side>('new')
  const taken = design.stage === 'taken'
  const live = design.live
  // The other side is the live site itself while the new design is not on it, else the page the site had before.
  const showsNow = !taken || live === 'other'
  const url = (old: boolean, frame = false) => (old && showsNow && nowUrl ? nowUrl : customPreviewUrl(siteId, tenantSlug, old ? { old: true } : {}, frame))
  const spin = (a: CustomAction) => (busy === a ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null)
  const label = { new: t('ready.newDesign'), old: showsNow ? t('ready.now') : t('ready.oldDesign') }

  async function act(action: Act) {
    const ask =
      action === 'use' ? { title: t('ready.useTitle'), message: t('ready.useMessage'), confirmLabel: t('ready.use') }
      : action === 'back' ? { title: t('ready.backTitle'), message: t('ready.backMessage'), confirmLabel: t('ready.back') }
      : { title: t('ready.dropTitle'), message: t('ready.dropMessage'), confirmLabel: t('ready.drop'), variant: 'danger' as const }
    if (await confirm(ask)) onAct(action)
  }

  const status = !taken ? t('ready.note') : live === 'old' ? t('ready.liveOld') : live === 'other' ? t('ready.liveOther') : t('ready.liveNew')
  const look = design.look ? (design.look.repaired ? t('ready.repaired', { count: design.look.repaired }) : t('ready.checked')) : ''
  const useBtn = (
    <button type="button" onClick={() => act('use')} disabled={!!busy} className={`${primaryBtn} max-md:flex-1`}>
      {spin('use')} {t('ready.use')}
    </button>
  )
  const backBtn = (main: boolean) => (
    <button type="button" onClick={() => act('back')} disabled={!!busy} data-fold-always={main ? undefined : ''} className={`${secondaryBtn} ${main ? 'max-md:flex-1' : ''}`}>
      {spin('back') ?? <Undo2 className="h-4 w-4" aria-hidden />} {t('ready.back')}
    </button>
  )

  const frame = (s: Side) => {
    const old = s === 'old'
    const onSite = old ? live !== 'new' : live === 'new'
    return (
      <div key={s} data-side={s} className={`flex min-w-0 flex-col gap-2 ${side === s ? '' : 'max-md:hidden'}`}>
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm font-semibold text-foreground">
            <span className="max-md:sr-only">{label[s]}</span>
            {onSite && <span className="ms-2 inline-block rounded-full org-gold-soft px-2 py-0.5 text-xs font-medium max-md:ms-0">{t('ready.onSite')}</span>}
          </p>
          <a href={url(old)} target="_blank" rel="noopener noreferrer" className={`${ghostBtn} shrink-0 px-2`}>
            {t('open')} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
          </a>
        </div>
        <DesignFrame src={url(old, true)} title={label[s]} kind={kind} />
      </div>
    )
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card title={taken ? t('ready.takenHeading') : t('ready.heading')} zari={!taken}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-[min(100%,18rem)] flex-1 break-words text-sm text-foreground-secondary">{look ? `${status} ${look}` : status}</p>
          <ActionCorner className="flex flex-wrap items-center justify-end gap-2 max-md:w-full max-md:flex-nowrap"
            primary={!taken || live !== 'new' ? useBtn : backBtn(true)}>
            {!taken && (
              <button type="button" onClick={() => act('drop')} disabled={!!busy} data-fold-always="" className={secondaryBtn}>
                {spin('drop')} {t('ready.drop')}
              </button>
            )}
            {taken && live === 'other' && backBtn(false)}
          </ActionCorner>
        </div>
        {problem}

        <div className="mt-5 flex items-center justify-between gap-2">
          <Segmented ariaLabel={t('ready.compare')} value={side} onChange={setSide} size="sm" wrap="fill" className="min-w-0 flex-1 md:hidden"
            options={[{ value: 'new', label: label.new }, { value: 'old', label: label.old }]} />
          <Segmented ariaLabel={t('frame.label')} value={kind} onChange={setKind} size="sm" className="shrink-0 md:ms-auto"
            options={[
              { value: 'phone', label: <span className="max-md:sr-only">{t('frame.phone')}</span>, icon: Smartphone, title: t('frame.phone') },
              { value: 'computer', label: <span className="max-md:sr-only">{t('frame.computer')}</span>, icon: Monitor, title: t('frame.computer') },
            ]} />
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          {frame('new')}
          {frame('old')}
        </div>
      </Card>
      <Card title={t('changes.heading')}>
        <Changes siteId={siteId} left={design.changesLeft} asked={design.changes} busy={busy === 'changes'} notice={changesProblem} onSend={onChanges}
          problem={design.code === 'changes_failed' ? 'failed' : design.code === 'changes_unclear' ? 'unclear' : null} />
      </Card>
    </div>
  )
}
