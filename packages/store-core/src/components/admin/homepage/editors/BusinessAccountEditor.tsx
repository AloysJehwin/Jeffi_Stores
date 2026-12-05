'use client'

import { useTranslations } from 'next-intl'
import { BUSINESS_ACCOUNT_TILES, businessAccountConfig, type BusinessAccountTile } from '@/lib/catalog/homepage-sections'
import { Grid, HeadingFields, LABEL_CLASS, Text, VisitorField, useSectionBinding, type EditorProps } from './fields'

export default function BusinessAccountEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const { tiles } = businessAccountConfig(section)
  const contact = (section.config?.contact ?? {}) as Record<string, unknown>
  const tileLabels: Record<BusinessAccountTile, string> = {
    orders: t('homepage.editors.businessAccount.tiles.orders'),
    payments: t('homepage.editors.businessAccount.tiles.payments'),
    quotes: t('homepage.editors.businessAccount.tiles.quotes'),
  }
  const contactFields = [
    {
      key: 'name',
      label: t('homepage.editors.businessAccount.name'),
      placeholder: t('homepage.editors.businessAccount.namePlaceholder'),
    },
    { key: 'phone', label: t('homepage.editors.businessAccount.phone'), placeholder: '+91 98765 43210' },
    { key: 'email', label: t('homepage.editors.businessAccount.email'), placeholder: 'sales@example.com' },
  ] as const

  const toggle = (tile: BusinessAccountTile) => {
    const next = tiles.includes(tile) ? tiles.filter(x => x !== tile) : [...tiles, tile]
    b.saveConfig({ tiles: BUSINESS_ACCOUNT_TILES.filter(x => next.includes(x)) })
  }

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.businessAccount.eyebrowHint')} />

      <div className="sm:col-span-2">
        <span className={LABEL_CLASS}>{t('homepage.editors.businessAccount.show')}</span>
        <p className="text-[11px] text-foreground-muted mb-2">{t('homepage.editors.businessAccount.companyAlways')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {BUSINESS_ACCOUNT_TILES.map(tile => (
            <label
              key={tile}
              className="flex items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 max-md:min-h-11 text-sm text-foreground cursor-pointer"
            >
              <input
                type="checkbox"
                checked={tiles.includes(tile)}
                disabled={!canWrite}
                onChange={() => toggle(tile)}
                className="accent-accent-500"
              />
              <span className="min-w-0 flex-1 truncate" title={tileLabels[tile]}>{tileLabels[tile]}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="sm:col-span-2">
        <p className="text-xs font-semibold text-foreground">{t('homepage.editors.businessAccount.salesContact')}</p>
        <p className="text-[11px] text-foreground-muted">{t('homepage.editors.businessAccount.salesContactHint')}</p>
      </div>
      {contactFields.map(f => (
        <Text
          key={f.key}
          label={f.label}
          value={typeof contact[f.key] === 'string' ? (contact[f.key] as string) : ''}
          disabled={!canWrite}
          placeholder={f.placeholder}
          ai={false}
          maxLength={f.key === 'phone' ? 30 : 120}
          onCommit={v => b.saveConfig({ contact: { ...contact, [f.key]: v.trim() || null } })}
        />
      ))}
      <VisitorField props={props} />
    </Grid>
  )
}
