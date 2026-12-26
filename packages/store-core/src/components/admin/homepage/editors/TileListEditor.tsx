'use client'

import { Fragment, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import type { SelectOption } from '@/components/admin/AdminSelect'
import type { MediaSize } from '@/components/admin/media/MediaField'
import { useConfirm } from '@/contexts/ConfirmContext'
import IconByName from '@/components/visitor/home/IconByName'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ICON_OPTIONS } from './icon-options'
import { LABEL_CLASS, Image, Select, Text, TextArea } from './fields'

export type Tile = Record<string, string>

export interface TileField {
  key: string
  label: string
  kind?: 'text' | 'textarea' | 'select' | 'image' | 'custom'
  options?: SelectOption[]
  placeholder?: string
  hint?: string
  /** For `image`: the size preset(s) for the preview and AI. */
  size?: MediaSize | MediaSize[]
  /** For `image`: a sibling key holding the slot's MP4/WebM; the slot then accepts video. */
  videoKey?: string
  /** For `image`: the AI prompt to start from. */
  defaultPrompt?: string
  /** The field's English name for the AI, where `label` is translated. */
  aiLabel?: string
  /** For `custom`: draws the control for this key (e.g. a product picker); `patch` sets several keys at once. */
  render?: (value: string, onCommit: (v: string) => void, patch: (p: Tile) => void) => React.ReactNode
}

interface TileListEditorProps {
  label: string
  hint?: string
  tiles: Tile[]
  /** Built-in tiles the storefront shows while none are saved; shown and editable in their place. */
  defaults?: Tile[]
  /** The same fields for every tile, or per tile (fields that depend on a tile's kind). */
  fields: TileField[] | ((tile: Tile) => TileField[])
  blank: Tile
  disabled: boolean
  max?: number
  /** Prepended to what the AI sparkle on each tile's copy is told, e.g. the story the slides belong to. */
  aiContext?: string
  /** False for tiles without an icon, such as About stats. */
  showIcon?: boolean
  itemLabel?: string
  onCommit: (tiles: Tile[]) => void
}

// Links, ids and numbers are not copy, so they get no AI sparkle.
const NOT_COPY_KEY = /(url|href|link|id|slug|code|email|phone|seconds|days|weight|value|purchase|discount)$/i

const BTN_CLASS =
  'px-2 py-1 max-md:min-h-control text-xs font-medium rounded-md border border-border-secondary bg-surface text-foreground hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed'

/** Icons whose name in brackets is Indian. */
const ABROAD_ICONS = new Set(['Receipt', 'Banknote', 'MapPin'])

export default function TileListEditor({
  label,
  hint,
  tiles,
  defaults,
  fields,
  blank,
  disabled,
  max = 8,
  aiContext,
  showIcon = true,
  itemLabel,
  onCommit,
}: TileListEditorProps) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const abroad = !useStoreIsIndia()
  const itemName = itemLabel ?? t('homepage.tiles.tile')
  const [confirmingRestore, setConfirmingRestore] = useState(false)
  const confirm = useConfirm()
  const usingDefaults = tiles.length === 0 && !!defaults?.length
  const shown = usingDefaults && defaults ? defaults : tiles

  function replace(index: number, patch: Tile) {
    onCommit(shown.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  async function remove(index: number) {
    const title = t('homepage.tiles.removeTitle', { item: itemName.toLowerCase(), number: index + 1 })
    if (!(await confirm({ title, message: t('homepage.tiles.removeMessage'), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    onCommit(shown.filter((_, j) => j !== index))
  }

  function move(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= shown.length) return
    const next = [...shown]
    const [row] = next.splice(index, 1)
    next.splice(target, 0, row)
    onCommit(next)
  }

  function tileContext(index: number, tile: Tile) {
    const lead = tile.headline || tile.title || tile.label || tile.text
    const where = `${label}${hint ? ` (${hint})` : ''}: ${itemName.toLowerCase()} ${index + 1} of ${shown.length}`
    return `${aiContext ? `${aiContext} ` : ''}${where}${lead ? `, "${lead}"` : ''}.`
  }

  return (
    <div className="sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <label className={`${LABEL_CLASS} mb-0`}>{label}</label>
        <div className="flex flex-wrap items-center gap-1">
          {!usingDefaults &&
            tiles.length > 0 &&
            !!defaults?.length &&
            (confirmingRestore ? (
              <>
                <span className="text-[11px] text-foreground-muted">{t('homepage.tiles.restoreQuestion')}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setConfirmingRestore(false)
                    onCommit([])
                  }}
                  className={`${BTN_CLASS} text-red-600 dark:text-red-400`}
                >
                  {t('homepage.tiles.restore')}
                </button>
                <button type="button" onClick={() => setConfirmingRestore(false)} className={BTN_CLASS}>
                  {tc('actions.cancel')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setConfirmingRestore(true)}
                className={BTN_CLASS}
              >
                {t('homepage.tiles.restoreBuiltIn')}
              </button>
            ))}
          <button
            type="button"
            disabled={disabled || shown.length >= max}
            onClick={() => onCommit([...shown, { ...blank }])}
            className={BTN_CLASS}
          >
            {t('homepage.tiles.add')}
          </button>
        </div>
      </div>
      {hint && <p className="text-[11px] text-foreground-muted mb-2">{hint}</p>}

      {usingDefaults && (
        <p className="text-xs text-foreground-muted rounded-lg border border-border-default bg-surface-secondary/40 px-3 py-2 mb-3">
          {t('homepage.tiles.builtInNotice')}
        </p>
      )}

      {shown.length === 0 && (
        <p className="text-xs text-foreground-muted rounded-lg border border-border-default bg-surface-secondary/40 px-3 py-2">
          {t('homepage.tiles.empty')}
        </p>
      )}

      <div className="space-y-3">
        {shown.map((tile, i) => (
          <div key={i} className="rounded-lg border border-border-default bg-surface-secondary/30 p-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 min-w-0">
                {showIcon && (
                  <span className="w-7 h-7 rounded-md bg-accent-500/10 flex items-center justify-center flex-shrink-0">
                    <IconByName name={tile.icon} className="w-4 h-4 text-accent-500" />
                  </span>
                )}
                <span className="text-xs font-semibold text-foreground truncate">
                  {itemName} {i + 1}
                </span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <IconButton icon={ChevronUp} label={t('homepage.tiles.up')} size="sm" disabled={disabled || i === 0} onClick={() => move(i, -1)} />
                <IconButton icon={ChevronDown} label={t('homepage.tiles.down')} size="sm" disabled={disabled || i === shown.length - 1} onClick={() => move(i, 1)} />
                <IconButton icon={Trash2} label={tc('actions.remove')} variant="danger" size="sm" disabled={disabled} onClick={() => remove(i)} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {showIcon && (
                <Select
                  label={t('homepage.tiles.icon')}
                  value={tile.icon ?? ''}
                  // i18n-keys: admin.core.homepage.icons.*, admin.core.homepage.abroad.icons.*
                  options={ICON_OPTIONS.map(o => ({ value: o.value, label: t(`homepage.${abroad && ABROAD_ICONS.has(o.value) ? 'abroad.' : ''}icons.${o.value}`) }))}
                  disabled={disabled}
                  placeholder={t('homepage.tiles.chooseIcon')}
                  onChange={v => replace(i, { icon: v })}
                />
              )}
              {(typeof fields === 'function' ? fields(tile) : fields).map(f =>
                f.kind === 'custom' ? (
                  <Fragment key={`${i}-${f.key}`}>
                    {f.render?.(
                      tile[f.key] ?? '',
                      v => replace(i, { [f.key]: v }),
                      p => replace(i, p)
                    )}
                  </Fragment>
                ) : f.kind === 'textarea' ? (
                  <TextArea
                    key={`${i}-${f.key}`}
                    label={f.label}
                    aiLabel={f.aiLabel}
                    value={tile[f.key] ?? ''}
                    disabled={disabled}
                    hint={f.hint}
                    rows={2}
                    ai={!NOT_COPY_KEY.test(f.key)}
                    aiContext={tileContext(i, tile)}
                    onCommit={v => replace(i, { [f.key]: v })}
                  />
                ) : f.kind === 'image' ? (
                  <Image
                    key={`${i}-${f.key}`}
                    label={f.label}
                    value={tile[f.key] ?? ''}
                    video={f.videoKey ? (tile[f.videoKey] ?? '') : ''}
                    allowVideo={!!f.videoKey}
                    size={f.size}
                    defaultPrompt={f.defaultPrompt}
                    disabled={disabled}
                    hint={f.hint}
                    placeholder={f.placeholder}
                    onCommit={(img, vid) =>
                      replace(i, f.videoKey ? { [f.key]: img, [f.videoKey]: vid } : { [f.key]: img })
                    }
                  />
                ) : f.kind === 'select' ? (
                  <Select
                    key={`${i}-${f.key}`}
                    label={f.label}
                    value={tile[f.key] ?? ''}
                    options={f.options ?? []}
                    disabled={disabled}
                    hint={f.hint}
                    placeholder={f.placeholder}
                    onChange={v => replace(i, { [f.key]: v })}
                  />
                ) : (
                  <Text
                    key={`${i}-${f.key}`}
                    label={f.label}
                    aiLabel={f.aiLabel}
                    value={tile[f.key] ?? ''}
                    disabled={disabled}
                    hint={f.hint}
                    placeholder={f.placeholder}
                    ai={!NOT_COPY_KEY.test(f.key)}
                    aiContext={tileContext(i, tile)}
                    onCommit={v => replace(i, { [f.key]: v })}
                  />
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function readTiles(raw: unknown, keys: string[]): Tile[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map(r => Object.fromEntries(keys.map(k => [k, typeof r[k] === 'string' ? (r[k] as string) : ''])))
}
