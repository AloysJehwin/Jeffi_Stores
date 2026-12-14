'use client'

import { useTranslations } from 'next-intl'
import { FormField, NumberInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { AGE, GENDERS, PLATFORMS, type MadsWizardBootstrap } from '@/lib/meta-ads/campaign-spec'
import GeoSearch from './GeoSearch'
import type { Spec } from './draft'

const clamp = (n: number) => Math.min(AGE.max, Math.max(AGE.min, Math.round(n) || AGE.min))

function Check({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'opacity-60' : ''}`}>
      <input type="checkbox" className="h-4 w-4 rounded border-border-default accent-accent-500" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export default function StepAudience({ spec, patch, b }: { spec: Spec; patch: (p: Partial<Spec>) => void; b: MadsWizardBootstrap }) {
  const t = useTranslations('admin.marketing')
  const a = spec.audience
  const setAud = (p: Partial<Spec['audience']>) => patch({ audience: { ...a, ...p } })
  const pl = spec.placements
  const setPl = (p: Partial<Spec['placements']>) => patch({ placements: { automatic: true, platforms: [], ...pl, ...p } })
  const platforms = pl.platforms ?? []
  const toggle = (p: (typeof PLATFORMS)[number], on: boolean) => setPl({ platforms: on ? [...platforms, p] : platforms.filter(x => x !== p) })
  return (
    <div className="space-y-4">
      <FormField label={t('metaAds.wizard.audience.locations')} hint={t('metaAds.wizard.audience.locationsHint')} required>
        <GeoSearch value={a.locations} onChange={locations => setAud({ locations })} />
      </FormField>

      <div className="space-y-3 rounded-xl border border-border-default p-4">
        <Check checked={a.advantage ?? true} onChange={advantage => setAud({ advantage, ageMin: advantage ? Math.min(a.ageMin, AGE.advantageMinCap) : a.ageMin })} label={t('metaAds.wizard.audience.advantage')} />
        <p className="text-xs text-foreground-muted">{t('metaAds.wizard.audience.advantageHint', { max: AGE.advantageMinCap })}</p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FormField label={t('metaAds.wizard.audience.ageMin')} hint={a.advantage ? t('metaAds.wizard.audience.ageMinCap', { max: AGE.advantageMinCap }) : undefined}>
            <NumberInput
              min={AGE.min}
              max={a.advantage ? AGE.advantageMinCap : AGE.max}
              value={a.ageMin}
              onChange={e => setAud({ ageMin: Number(e.target.value) })}
              onBlur={() => setAud({ ageMin: clamp(a.ageMin) })}
            />
          </FormField>
          {!a.advantage && (
            <>
              <FormField label={t('metaAds.wizard.audience.ageMax')}>
                <NumberInput min={AGE.min} max={AGE.max} value={a.ageMax} onChange={e => setAud({ ageMax: Number(e.target.value) })} onBlur={() => setAud({ ageMax: clamp(a.ageMax) })} />
              </FormField>
              {/* i18n-keys: admin.marketing.metaAds.wizard.gender.* */}
              <FormField label={t('metaAds.wizard.audience.gender')}>
                <SegmentedControl
                  ariaLabel={t('metaAds.wizard.audience.gender')}
                  value={a.gender ?? 'all'}
                  onChange={gender => setAud({ gender })}
                  options={GENDERS.map(g => ({ value: g, label: t(`metaAds.wizard.gender.${g}`) }))}
                />
              </FormField>
            </>
          )}
        </div>
      </div>

      <FormField label={t('metaAds.wizard.audience.placements')} hint={t(pl.automatic ?? true ? 'metaAds.wizard.audience.automaticHint' : 'metaAds.wizard.audience.manualHint')}>
        <SegmentedControl
          ariaLabel={t('metaAds.wizard.audience.placements')}
          value={(pl.automatic ?? true) ? 'auto' : 'manual'}
          onChange={v => setPl({ automatic: v === 'auto' })}
          options={[
            { value: 'auto', label: t('metaAds.wizard.audience.automatic') },
            { value: 'manual', label: t('metaAds.wizard.audience.manual') },
          ]}
        />
      </FormField>
      {!(pl.automatic ?? true) && (
        <div className="flex flex-wrap gap-4">
          {/* i18n-keys: admin.marketing.metaAds.wizard.platform.* */}
          {PLATFORMS.map(p => (
            <Check key={p} checked={platforms.includes(p)} onChange={on => toggle(p, on)} label={t(`metaAds.wizard.platform.${p}`)} disabled={p === 'instagram' && !b.page?.instagram} />
          ))}
        </div>
      )}
    </div>
  )
}
