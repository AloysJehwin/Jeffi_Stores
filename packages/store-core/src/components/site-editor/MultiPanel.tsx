'use client'

import { ClipboardPaste, Copy, Group, Scissors, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { AlignKind, DistributeAxis } from '@/lib/site/code/arrange'
import { ALIGNS } from './FreePanel'

// The actions shared by several selected elements: group, copy, cut, duplicate, delete, and (free layers in one frame)
// align to the selection's bounds and distribute.
// i18n-keys: ui.siteEditor.align.*

export interface MultiPanelProps {
  count: number
  canWrite: boolean
  /** All of them are free layers at the breakpoint being edited. */
  free: boolean
  onGroup: () => void
  onDuplicate: () => void
  onDelete: () => void
  onCopy: () => void
  onCut: () => void
  onPaste?: () => void
  onAlign: (kind: AlignKind) => void
  onDistribute: (axis: DistributeAxis) => void
}

export default function MultiPanel({ count, canWrite, free, onGroup, onDuplicate, onDelete, onCopy, onCut, onPaste, onAlign, onDistribute }: MultiPanelProps) {
  const t = useTranslations('ui.siteEditor')
  const tc = useTranslations('common')
  const btn = 'inline-flex items-center gap-1 rounded-md border border-border-default px-2 h-7 max-md:h-control text-xs text-foreground-secondary hover:text-foreground disabled:opacity-40'
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-foreground">{t('multi.selected', { count })}</p>
      <p className="text-[11px] text-foreground-muted">{t('multi.help')}</p>
      {canWrite && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} onClick={onGroup} title={t('actions.groupHint')}>
            <Group className="h-3.5 w-3.5" /> {t('actions.group')}
          </button>
          <button type="button" className={btn} onClick={onDuplicate} title={t('actions.duplicateHint')}>
            <Copy className="h-3.5 w-3.5" /> {t('actions.duplicate')}
          </button>
          <button type="button" className={btn} onClick={onCopy} title={t('actions.copyHint')}>
            <Copy className="h-3.5 w-3.5" /> {t('actions.copy')}
          </button>
          <button type="button" className={btn} onClick={onCut} title={t('actions.cutHint')}>
            <Scissors className="h-3.5 w-3.5" /> {t('actions.cut')}
          </button>
          {onPaste && (
            <button type="button" className={btn} onClick={onPaste} title={t('actions.pasteHint')}>
              <ClipboardPaste className="h-3.5 w-3.5" /> {t('actions.paste')}
            </button>
          )}
          <button type="button" className={btn} onClick={onDelete} title={tc('actions.delete')}>
            <Trash2 className="h-3.5 w-3.5" /> {tc('actions.delete')}
          </button>
        </div>
      )}
      {canWrite && free && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('multi.align')}</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('multi.alignSelection')}>
            {ALIGNS.map(a => (
              <button key={a.kind} type="button" className={btn} onClick={() => onAlign(a.kind)} aria-label={t('multi.toSelection', { align: t(`align.${a.kind}`) })} title={t(`align.${a.kind}`)}>
                <a.Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('multi.distribute')}>
            <button type="button" className={btn} disabled={count < 3} onClick={() => onDistribute('x')}>
              {t('multi.across')}
            </button>
            <button type="button" className={btn} disabled={count < 3} onClick={() => onDistribute('y')}>
              {t('multi.down')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
