'use client'

import CustomSelect from '@/components/visitor/CustomSelect'
import { useTranslations } from 'next-intl'

export interface AddressFormData {
  address_type: string
  full_name: string
  address_line1: string
  address_line2: string
  landmark: string
  city: string
  state: string
  postal_code: string
  country: string
  phone: string
  is_default: boolean
}

interface AccountAddressFormProps {
  formData: AddressFormData
  setFormData: (data: AddressFormData) => void
  editing: boolean
  isSaving: boolean
  pinLookupState: 'idle' | 'loading' | 'found' | 'error'
  localities: string[]
  onPincodeChange: (value: string) => void
  onSubmit: (e: React.FormEvent) => void
  onCancel: () => void
}

export default function AccountAddressForm({
  formData,
  setFormData,
  editing,
  isSaving,
  pinLookupState,
  localities,
  onPincodeChange,
  onSubmit,
  onCancel,
}: AccountAddressFormProps) {
  const t = useTranslations('ui.address')
  const tc = useTranslations('common')
  const pinLookupDone = pinLookupState === 'found'

  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 mb-6">
      <h2 className="ui-heading text-xl font-bold text-foreground mb-6">{editing ? t('form.editTitle') : t('form.addTitle')}</h2>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CustomSelect
            id="address_type"
            label={t('form.type')}
            value={formData.address_type}
            onChange={val => setFormData({ ...formData, address_type: val })}
            required
            options={[
              { value: 'shipping', label: t('typeOption.shipping') },
              { value: 'billing', label: t('typeOption.billing') },
              { value: 'both', label: t('typeOption.both') },
            ]}
          />
          <div>
            <label htmlFor="full_name" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.fullName')}
            </label>
            <input
              autoComplete="name"
              id="full_name"
              type="text"
              value={formData.full_name}
              onChange={e => setFormData({ ...formData, full_name: e.target.value })}
              className="ui-input w-full px-4 py-2 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="phone" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.phone')}
          </label>
          <div className="flex">
            <span className="ui-addon inline-flex items-center px-4 py-2 border border-r-0 border-border-secondary rounded-l-lg bg-surface text-foreground-secondary text-sm font-medium">
              +91
            </span>
            <input
              autoComplete="tel-national"
              id="phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={formData.phone}
              onChange={e => setFormData({ ...formData, phone: e.target.value.replace(/\D/g, '') })}
              className="ui-input w-full px-4 py-2 border border-border-secondary rounded-r-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              placeholder="00000 00000"
              required
            />
          </div>
          {formData.phone && formData.phone.length > 0 && formData.phone.length !== 10 && (
            <p className="mt-1 text-xs text-red-500">{t('phoneInvalid')}</p>
          )}
        </div>

        <div>
          <label htmlFor="address_line1" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.line1')}
          </label>
          <input
            autoComplete="address-line1"
            id="address_line1"
            type="text"
            value={formData.address_line1}
            onChange={e => setFormData({ ...formData, address_line1: e.target.value })}
            className="ui-input w-full px-4 py-2 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            placeholder={t('form.line1Placeholder')}
            required
          />
        </div>

        <div>
          <label htmlFor="postal_code" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.pin')}
          </label>
          <div className="relative">
            <input
              autoComplete="postal-code"
              id="postal_code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={formData.postal_code}
              onChange={e => onPincodeChange(e.target.value)}
              className="ui-input w-full px-4 py-2 pr-10 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              placeholder={t('form.pinPlaceholder')}
              required
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              {pinLookupState === 'loading' && (
                <div className="animate-spin w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full" />
              )}
              {pinLookupState === 'found' && (
                <svg className="w-4 h-4 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
              {pinLookupState === 'error' && (
                <svg className="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </div>
          </div>
          {pinLookupState === 'error' && (
            <p className="mt-1 text-xs text-red-500">{t('form.pinNotFound')}</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="city" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.city')}
            </label>
            <input
              autoComplete="address-level2"
              id="city"
              type="text"
              value={formData.city}
              readOnly={pinLookupDone}
              onChange={e => !pinLookupDone && setFormData({ ...formData, city: e.target.value })}
              className={`ui-input w-full px-4 py-2 border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
              }`}
              placeholder={t('form.autoFilled')}
              required
            />
          </div>
          <div>
            <label htmlFor="state" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.state')}
            </label>
            <input
              autoComplete="address-level1"
              id="state"
              type="text"
              value={formData.state}
              readOnly={pinLookupDone}
              onChange={e => !pinLookupDone && setFormData({ ...formData, state: e.target.value })}
              className={`ui-input w-full px-4 py-2 border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
              }`}
              placeholder={t('form.autoFilled')}
              required
            />
          </div>
        </div>

        {localities.length > 0 ? (
          <CustomSelect
            id="address_line2"
            label={t('form.locality')}
            value={formData.address_line2}
            onChange={val => setFormData({ ...formData, address_line2: val })}
            placeholder={t('form.selectLocality')}
            options={localities.map(loc => ({ value: loc, label: loc }))}
          />
        ) : (
          <div>
            <label htmlFor="address_line2" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.locality')}
            </label>
            <input
              autoComplete="address-line2"
              id="address_line2"
              type="text"
              value={formData.address_line2}
              onChange={e => setFormData({ ...formData, address_line2: e.target.value })}
              className="ui-input w-full px-4 py-2 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              placeholder={t('form.localityPlaceholder')}
            />
          </div>
        )}

        <div>
          <label htmlFor="landmark" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.landmark')}
          </label>
          <input
            id="landmark"
            type="text"
            value={formData.landmark}
            onChange={e => setFormData({ ...formData, landmark: e.target.value })}
            className="ui-input w-full px-4 py-2 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            placeholder={t('form.landmarkPlaceholder')}
          />
        </div>

        <div className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            id="is_default"
            checked={formData.is_default}
            onChange={e => setFormData({ ...formData, is_default: e.target.checked })}
            className="w-4 h-4 text-accent-600 border-border-secondary rounded focus:ring-accent-500"
          />
          <label htmlFor="is_default" className="text-sm text-foreground-secondary">
            {t('form.setDefault')}
          </label>
        </div>

        <div className="flex flex-wrap gap-3 sm:gap-4">
          <button
            type="submit"
            disabled={isSaving}
            className="ui-btn flex-1 sm:flex-none justify-center px-6 py-3 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors font-semibold disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center"
          >
            {isSaving ? (
              <>
                <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full mr-2"></div>
                {tc('status.saving')}
              </>
            ) : editing ? (
              t('form.update')
            ) : (
              t('form.save')
            )}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="ui-btn flex-1 sm:flex-none px-6 py-3 bg-surface-secondary text-foreground-secondary rounded-lg hover:bg-border-default transition-colors font-semibold disabled:opacity-50"
          >
            {tc('actions.cancel')}
          </button>
        </div>
      </form>
    </div>
  )
}
