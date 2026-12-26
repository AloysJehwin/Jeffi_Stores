'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signLabel } from '@/components/admin/kit/format'
import { rewardsGameConfig, rewardsGamePlayable, type RewardPrize } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  HeadingFields,
  Note,
  Select,
  Text,
  sectionCopy,
  useCopyHint,
  useSectionBinding,
  type EditorProps,
} from './fields'
import TileListEditor, { type Tile } from './TileListEditor'

const MODES = ['wheel', 'scratch']
const LIMITS = ['once', 'daily', 'weekly']
const KINDS = ['percent', 'fixed', 'none']

// `id` rides along as a hidden tile key: issued coupons reference the prize by it.
const PRIZE_KEYS = ['id', 'label', 'kind', 'value', 'minPurchase', 'maxDiscount', 'validDays', 'weight']
const NUMERIC = ['value', 'minPurchase', 'maxDiscount', 'validDays', 'weight'] as const
const BLANK: Tile = { id: '', label: '', kind: 'percent', value: '', minPurchase: '', maxDiscount: '', validDays: '', weight: '' }

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

function readPrizes(raw: unknown): Tile[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map(p => Object.fromEntries(PRIZE_KEYS.map(k => [k, text(p[k])])))
}

// What gets saved: ids minted for new prizes, numbers stored as numbers or left out.
function serialize(tiles: Tile[]) {
  return tiles.map(t => {
    const out: Record<string, unknown> = { id: t.id || crypto.randomUUID(), label: t.label, kind: t.kind }
    for (const k of NUMERIC) {
      const n = parseFloat(t[k])
      if (Number.isFinite(n)) out[k] = n
    }
    return out
  })
}

function odds(prizes: RewardPrize[]): { label: string; count: number }[] {
  const total = prizes.reduce((sum, p) => sum + p.weight, 0)
  return prizes.map(p => ({ label: p.label, count: Number((total / p.weight).toFixed(1)) }))
}

export default function RewardsGameEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const region = useStoreConfig().region
  const india = region?.isIndia !== false
  const hintFor = useCopyHint()
  const { section, canWrite, onChange, onSave } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)
  const game = rewardsGameConfig(section)
  const tiles = readPrizes(b.cfg.prizes)
  const unused = tiles.length - game.prizes.length
  const minted = useRef(false)

  // One key per section, minted the first time a writer opens it and never replaced afterwards
  // (the server ignores a malformed key, so replacing one of those loses nothing).
  useEffect(() => {
    if (game.gameKey || !canWrite || minted.current) return
    minted.current = true
    const next = { ...(section.config ?? {}), gameKey: crypto.randomUUID() }
    onChange(section.id, { config: next })
    onSave(section.id, { config: next })
  }, [game.gameKey, canWrite, section.id, section.config, onChange, onSave])

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.rewardsGame.eyebrowHint')} />
      <Select
        label={t('homepage.editors.rewardsGame.gameType')}
        value={game.mode}
        // i18n-keys: admin.core.homepage.editors.rewardsGame.modes.*
        options={MODES.map(value => ({ value, label: t(`homepage.editors.rewardsGame.modes.${value}`) }))}
        disabled={!canWrite}
        onChange={v => b.saveConfig({ mode: v })}
      />
      <Select
        label={t('homepage.editors.rewardsGame.playLimit')}
        value={game.playLimit}
        // i18n-keys: admin.core.homepage.editors.rewardsGame.limits.*
        options={LIMITS.map(value => ({ value, label: t(`homepage.editors.rewardsGame.limits.${value}`) }))}
        disabled={!canWrite}
        hint={india ? t('homepage.editors.rewardsGame.playLimitHint') : t('homepage.abroad.playLimitHint')}
        onChange={v => b.saveConfig({ playLimit: v })}
      />
      <Text
        label={t('homepage.fields.buttonLabel')}
        aiLabel="Button label"
        value={section.cta_label ?? d.ctaLabel ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.cta_label == null && !!d.ctaLabel, t('homepage.editors.rewardsGame.buttonHint'))}
        onCommit={b.ctaLabel}
      />

      <TileListEditor
        label={t('homepage.editors.rewardsGame.prizes')}
        hint={india ? t('homepage.editors.rewardsGame.prizesHint') : t('homepage.abroad.prizesHint')}
        tiles={tiles}
        fields={[
          {
            key: 'label',
            label: t('homepage.editors.shared.label'),
            aiLabel: 'Label',
            placeholder: t('homepage.editors.rewardsGame.labelPlaceholder'),
          },
          {
            key: 'kind',
            label: t('homepage.editors.rewardsGame.prizeType'),
            kind: 'select',
            // i18n-keys: admin.core.homepage.editors.rewardsGame.kinds.*
            options: KINDS.map(value => ({ value, label: !india && value === 'fixed' ? t('homepage.abroad.amountOff') : t(`homepage.editors.rewardsGame.kinds.${value}`) })),
          },
          {
            key: 'value',
            label: t('homepage.editors.rewardsGame.value'),
            placeholder: t('homepage.editors.rewardsGame.valuePlaceholder'),
          },
          {
            key: 'minPurchase',
            label: signLabel(t('homepage.editors.rewardsGame.minOrder'), region?.currency),
            placeholder: t('homepage.editors.rewardsGame.minOrderPlaceholder'),
          },
          {
            key: 'maxDiscount',
            label: signLabel(t('homepage.editors.rewardsGame.maxDiscount'), region?.currency),
            placeholder: t('homepage.editors.rewardsGame.maxDiscountPlaceholder'),
          },
          { key: 'validDays', label: t('homepage.editors.rewardsGame.validDays'), placeholder: '30' },
          { key: 'weight', label: t('homepage.editors.rewardsGame.weight'), placeholder: '1' },
        ]}
        blank={BLANK}
        disabled={!canWrite}
        max={12}
        showIcon={false}
        itemLabel={t('homepage.editors.rewardsGame.prize')}
        onCommit={next => b.saveConfig({ prizes: serialize(next) })}
      />
      {game.prizes.length > 0 && (
        <p className="sm:col-span-2 text-[11px] text-foreground-muted">
          {t('homepage.editors.rewardsGame.odds', {
            list: odds(game.prizes).map(p => t('homepage.editors.rewardsGame.oddsItem', p)).join(' · '),
          })}
        </p>
      )}
      <p className="sm:col-span-2 text-[11px] text-foreground-muted">
        {game.gameKey
          ? t('homepage.editors.rewardsGame.gameId', { id: game.gameKey })
          : t('homepage.editors.rewardsGame.gameIdPending')}
      </p>

      {!rewardsGamePlayable(game) && (
        <Note>{t('homepage.editors.rewardsGame.needTwo')}</Note>
      )}
      {unused > 0 && (
        <Note>{t(india ? 'homepage.editors.rewardsGame.unused' : 'homepage.abroad.unused', { count: unused })}</Note>
      )}
      <Note>{t('homepage.editors.rewardsGame.couponNote')}</Note>
      <Note>{t('homepage.editors.rewardsGame.planNote')}</Note>
    </Grid>
  )
}
