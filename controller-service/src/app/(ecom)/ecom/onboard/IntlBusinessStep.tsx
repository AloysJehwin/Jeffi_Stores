'use client'

import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import { Card } from '../dashboard/_components/Card'
import { Rise, errorCls, fieldInput, fieldLabel } from './ui'
import { taxIdIssue, taxIdRequired, vatPrefix } from '@controller/lib/kyb/intl'
import { KYB_DOCS, docNumberProblem, formatDocNumber } from '@controller/lib/kyb/requirements'
import { EMPTY_INTL_KYB, camel, libIdText, numberLabelText, patchDoc, type IntlKyb, type KybState } from './kyb'
import { taxIdText } from './kyb-intl'
import { IntlAddressFields } from './IntlFields'

// The wizard's Business step outside India (lib/kyb/intl.ts, D18): the business, its address in the country's format,
// who signs, a tax ID (a VAT number in the EU and the UK) and the documents: a photo ID, a proof of address and the
// registration when the business is registered. No PAN, business type or GST.

const optionalCls = 'font-normal text-foreground-muted'
const errCls = `mt-1 text-xs break-words ${errorCls}`
const hintCls = 'mt-1 text-xs text-foreground-muted'

export default function IntlBusinessStep({
  country,
  value: k,
  onChange,
  renderDoc,
}: {
  country: string
  value: KybState
  onChange: Dispatch<SetStateAction<KybState>>
  renderDoc: (docType: string, label: string) => ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const optional = <span className={optionalCls}>{t('onboard.field.optional')}</span>
  const set = (patch: Partial<KybState>) => onChange(v => ({ ...v, ...patch }))
  const intl = k.intlKyb ?? EMPTY_INTL_KYB
  const setIntl = (patch: Partial<IntlKyb>) => onChange(v => ({ ...v, intlKyb: { ...EMPTY_INTL_KYB, ...v.intlKyb, ...patch } }))
  const vat = taxIdRequired(country)
  const [taxLeft, setTaxLeft] = useState(false)
  const taxIssue = taxLeft ? taxIdIssue(country, intl.taxId) : null
  const reg = k.kybDocs.business_reg
  const [regLeft, setRegLeft] = useState(false)
  const regProblem = regLeft && reg?.s3Key ? docNumberProblem('business_reg', reg.number) : null
  // i18n-keys: controller.ecom.onboard.kybDoc.*
  const label = (docType: string) => t(`onboard.kybDoc.${camel(docType)}.label`)

  return (
    <div className="space-y-4">
      <Rise i={0}>
        <Card title={t('onboard.business.yourBusiness')}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <label htmlFor="biz-name" className={fieldLabel}>
                {t('onboard.field.legalName')}
              </label>
              <input id="biz-name" className={fieldInput} maxLength={200} value={k.bizName} onChange={e => set({ bizName: e.target.value })} />
              <p className={hintCls}>{t('onboard.intl.business.legalNameHint')}</p>
            </div>
            <div>
              <label htmlFor="biz-trade-name" className={fieldLabel}>
                {t('onboard.field.tradeName')} {optional}
              </label>
              <input id="biz-trade-name" className={fieldInput} maxLength={200} value={k.tradeName ?? ''} onChange={e => set({ tradeName: e.target.value })} />
              <p className={hintCls}>{t('onboard.business.tradeNameHint')}</p>
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={1}>
        <Card title={t('onboard.field.registeredAddress')}>
          <IntlAddressFields id="biz-addr" country={country} value={intl} onChange={a => setIntl(a)} />
        </Card>
      </Rise>

      <Rise i={2}>
        <Card title={t('onboard.field.signatory')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('onboard.intl.business.signatoryBody')}</p>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <label htmlFor="biz-signatory" className={fieldLabel}>
                {t('onboard.field.fullName')}
              </label>
              <input id="biz-signatory" className={fieldInput} maxLength={120} autoComplete="name" value={k.signatoryName} onChange={e => set({ signatoryName: e.target.value })} />
            </div>
            <div>
              <label htmlFor="biz-designation" className={fieldLabel}>
                {t('onboard.intl.business.role')} {optional}
              </label>
              <input id="biz-designation" className={fieldInput} maxLength={80} value={k.signatoryDesignation} onChange={e => set({ signatoryDesignation: e.target.value })} />
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={3}>
        <Card title={vat ? t('onboard.intl.business.vatTitle') : t('onboard.intl.business.taxTitle')}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <label htmlFor="biz-tax-id" className={fieldLabel}>
                {vat ? t('onboard.intl.business.vatNumber') : t('onboard.intl.business.taxId')} {vat ? null : optional}
              </label>
              <input
                id="biz-tax-id"
                className={fieldInput}
                maxLength={32}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder={vat ? vatPrefix(country) : undefined}
                aria-invalid={!!taxIssue}
                aria-describedby="biz-tax-id-hint"
                value={intl.taxId}
                onChange={e => setIntl({ taxId: e.target.value.toUpperCase() })}
                onBlur={() => setTaxLeft(true)}
              />
              {taxIssue ? (
                <p id="biz-tax-id-hint" className={errCls}>
                  {taxIdText(country, taxIssue, t)}
                </p>
              ) : (
                <p id="biz-tax-id-hint" className={hintCls}>
                  {vat ? t('onboard.intl.business.vatHint') : t('onboard.intl.business.taxHint')}
                </p>
              )}
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={4}>
        <Card title={t('onboard.intl.business.docsTitle')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('onboard.intl.business.docsBody')}</p>
          <div className="space-y-5">
            {renderDoc('photo_id', label('photo_id'))}
            {renderDoc('address_proof', label('address_proof'))}
            <div className="space-y-4 border-t border-border-default pt-5">
              <p className="text-sm text-foreground-secondary">{t('onboard.intl.business.registeredBody')}</p>
              {renderDoc('business_reg', label('business_reg'))}
              {reg?.s3Key && (
                <div className="lg:w-1/2">
                  <label htmlFor="reg-number" className={fieldLabel}>
                    {numberLabelText(KYB_DOCS.business_reg.numberLabel ?? '', t)}
                  </label>
                  <input
                    id="reg-number"
                    className={fieldInput}
                    maxLength={64}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    value={reg.number ?? ''}
                    onChange={e => onChange(v => patchDoc(v, 'business_reg', { number: e.target.value.toUpperCase() }))}
                    onBlur={e => {
                      setRegLeft(true)
                      if (e.target.value.trim()) onChange(v => patchDoc(v, 'business_reg', { number: formatDocNumber('business_reg', e.target.value) }))
                    }}
                  />
                  {regProblem && <p className={errCls}>{libIdText(regProblem, t)}</p>}
                </div>
              )}
            </div>
          </div>
        </Card>
      </Rise>
    </div>
  )
}
