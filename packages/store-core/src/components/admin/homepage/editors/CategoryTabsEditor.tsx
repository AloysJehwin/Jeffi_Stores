'use client'

import { useTranslations } from 'next-intl'
import { configIds, configNumber } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  HeadingFields,
  LABEL_CLASS,
  LimitField,
  NumberField,
  useSectionBinding,
  type EditorProps,
} from './fields'

const MAX_TABS = 8

export default function CategoryTabsEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const picked = configIds(section, 'categoryIds')
  const categories = props.options?.topCategories ?? []

  function toggle(id: string) {
    const next = picked.includes(id) ? picked.filter(p => p !== id) : [...picked, id].slice(0, MAX_TABS)
    b.saveConfig({ categoryIds: next })
  }

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.categoryTabs.eyebrowHint')} />
      <NumberField
        label={t('homepage.editors.categoryTabs.tabs')}
        value={configNumber(section, 'tabs', 4, MAX_TABS)}
        disabled={!canWrite}
        hint={t('homepage.editors.categoryTabs.tabsHint', { max: MAX_TABS })}
        onCommit={v => b.saveConfig({ tabs: Math.min(v, MAX_TABS) })}
      />
      <LimitField
        props={props}
        label={t('homepage.editors.categoryTabs.perTab')}
        hint={t('homepage.editors.categoryTabs.perTabHint')}
      />

      <div className="sm:col-span-2">
        <span className={LABEL_CLASS}>{t('homepage.editors.categoryTabs.categories')}</span>
        <p className="text-[11px] text-foreground-muted mb-2">
          {picked.length > 0
            ? t('homepage.editors.categoryTabs.showing', { count: picked.length })
            : t('homepage.editors.categoryTabs.noneTicked')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {categories.map(c => {
            const position = picked.indexOf(c.value)
            return (
              <label
                key={c.value}
                className="flex items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 max-md:min-h-control text-sm text-foreground cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={position >= 0}
                  disabled={!canWrite || (position < 0 && picked.length >= MAX_TABS)}
                  onChange={() => toggle(c.value)}
                  className="accent-accent-500"
                />
                <span className="min-w-0 flex-1 truncate" title={c.label}>{c.label}</span>
                {position >= 0 && (
                  <span className="text-[11px] text-foreground-muted tabular-nums">{position + 1}</span>
                )}
              </label>
            )
          })}
        </div>
      </div>
    </Grid>
  )
}
