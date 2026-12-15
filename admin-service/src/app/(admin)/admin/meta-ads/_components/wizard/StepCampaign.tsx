'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { FormField, MoneyInput, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { BUDGET_LEVELS, BUDGET_TYPES, GOALS, MIN_DAILY, OBJECTIVES, goalOf, type MadsWizardBootstrap, type Objective } from '@/lib/meta-ads/campaign-spec'
import { fromYmd, todayYmd, toYmd, type Spec } from './draft'

export interface StepProps {
  spec: Spec
  patch: (p: Partial<Spec>) => void
  b: MadsWizardBootstrap
}

export default function StepCampaign({ spec, patch, b, setObjective }: StepProps & { setObjective: (o: Objective) => void }) {
  const t = useTranslations('admin.marketing')
  const goal = goalOf({ objective: spec.objective, goal: spec.goal ?? null })
  const bud = spec.budget
  const setBudget = (p: Partial<Spec['budget']>) => patch({ budget: { ...bud, ...p } })
  const setSchedule = (p: Partial<Spec['schedule']>) => patch({ schedule: { start: null, end: null, ...spec.schedule, ...p } })
  return (
    <div className="space-y-4">
      <FormField label={t('metaAds.wizard.campaign.name')} required>
        <TextInput value={spec.name} maxLength={200} onChange={e => patch({ name: e.target.value })} />
      </FormField>

      {/* i18n-keys: admin.marketing.metaAds.wizard.objective.* */}
      <FormField label={t('metaAds.wizard.campaign.objective')} hint={t(`metaAds.wizard.objective.${spec.objective}Hint`)}>
        <SegmentedControl
          ariaLabel={t('metaAds.wizard.campaign.objective')}
          value={spec.objective}
          onChange={setObjective}
          options={OBJECTIVES.filter(o => o !== 'OUTCOME_ENGAGEMENT').map(o => ({ value: o, label: t(`metaAds.wizard.objective.${o}`) }))}
        />
      </FormField>
      {spec.objective === 'OUTCOME_SALES' && !b.pixelId && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">{t('metaAds.wizard.campaign.noPixel')}</p>
      )}

      {/* i18n-keys: admin.marketing.metaAds.wizard.goal.* */}
      <FormField label={t('metaAds.wizard.campaign.goal')} hint={t(`metaAds.wizard.goal.${goal}Hint`)}>
        <AdminSelect
          md
          className="w-full"
          ariaLabel={t('metaAds.wizard.campaign.goal')}
          value={goal}
          onChange={v => patch({ goal: v as Spec['goal'] })}
          options={GOALS[spec.objective].map(g => ({ value: g, label: t(`metaAds.wizard.goal.${g}`) }))}
        />
      </FormField>

      {/* i18n-keys: admin.marketing.metaAds.wizard.bid.* */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <FormField label={t('metaAds.wizard.campaign.bidStrategy')}>
          <AdminSelect
            md
            className="w-full"
            ariaLabel={t('metaAds.wizard.campaign.bidStrategy')}
            value={spec.bidStrategy ?? 'LOWEST_COST_WITHOUT_CAP'}
            onChange={v => patch({ bidStrategy: v as Spec['bidStrategy'], costCap: v === 'COST_CAP' ? spec.costCap ?? null : null })}
            options={[
              { value: 'LOWEST_COST_WITHOUT_CAP', label: t('metaAds.wizard.bid.LOWEST_COST_WITHOUT_CAP') },
              { value: 'COST_CAP', label: t('metaAds.wizard.bid.COST_CAP') },
            ]}
          />
        </FormField>
        {spec.bidStrategy === 'COST_CAP' && (
          <FormField label={t('metaAds.wizard.campaign.costCap')} hint={t('metaAds.wizard.campaign.costCapHint')} required>
            <MoneyInput min={0} value={spec.costCap ?? ''} onChange={e => patch({ costCap: Number(e.target.value) || null })} />
          </FormField>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-border-default p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-foreground">{t('metaAds.wizard.campaign.budgetTitle')}</p>
        {/* i18n-keys: admin.marketing.metaAds.wizard.level.* */}
        <FormField label={t('metaAds.wizard.campaign.budgetLevel')} hint={t(`metaAds.wizard.level.${bud.level}Hint`)}>
          <SegmentedControl
            ariaLabel={t('metaAds.wizard.campaign.budgetLevel')}
            value={bud.level}
            onChange={v => setBudget({ level: v })}
            options={BUDGET_LEVELS.map(l => ({ value: l, label: t(`metaAds.wizard.level.${l}`) }))}
          />
        </FormField>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* i18n-keys: admin.marketing.metaAds.wizard.budgetType.* */}
          <FormField label={t('metaAds.wizard.campaign.budgetType')}>
            <SegmentedControl
              ariaLabel={t('metaAds.wizard.campaign.budgetType')}
              value={bud.type}
              onChange={v => setBudget({ type: v })}
              options={BUDGET_TYPES.map(x => ({ value: x, label: t(`metaAds.wizard.budgetType.${x}`) }))}
            />
          </FormField>
          <FormField
            label={t(bud.type === 'daily' ? 'metaAds.wizard.campaign.dailyAmount' : 'metaAds.wizard.campaign.lifetimeAmount', { currency: b.currency })}
            hint={t('metaAds.wizard.campaign.amountHint', { min: MIN_DAILY, currency: b.currency })}
            required
          >
            <MoneyInput min={0} value={bud.amount || ''} onChange={e => setBudget({ amount: Number(e.target.value) || 0 })} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label={t('metaAds.wizard.campaign.start')} hint={t('metaAds.wizard.campaign.startHint')}>
            <DatePicker
              clearable
              min={todayYmd()}
              value={toYmd(spec.schedule.start)}
              onChange={v => setSchedule({ start: fromYmd(v, 'start') })}
              placeholder={t('metaAds.wizard.campaign.startPlaceholder')}
              aria-label={t('metaAds.wizard.campaign.start')}
            />
          </FormField>
          <FormField label={t('metaAds.wizard.campaign.end')} hint={bud.type === 'lifetime' ? t('metaAds.wizard.campaign.endRequired') : t('metaAds.wizard.campaign.endHint')} required={bud.type === 'lifetime'}>
            <DatePicker
              clearable
              min={toYmd(spec.schedule.start) || todayYmd()}
              value={toYmd(spec.schedule.end)}
              onChange={v => setSchedule({ end: fromYmd(v, 'end') })}
              placeholder={t('metaAds.wizard.campaign.endPlaceholder')}
              aria-label={t('metaAds.wizard.campaign.end')}
            />
          </FormField>
        </div>
      </div>
    </div>
  )
}
