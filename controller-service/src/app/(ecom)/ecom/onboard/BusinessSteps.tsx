'use client'

import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { ChoiceCards } from '../_ui'
import { Card } from '../dashboard/_components/Card'
import { Rise, errorCls, fieldInput, fieldLabel, noteCls } from './ui'
import { todayIst } from '@controller/lib/catalog/compliance'
import { ENTITY_TYPES, checkGstin, checkPan, idChars, type EntityType } from '@controller/lib/kyb/ids'
import {
  GST_EXEMPT_REASONS,
  INDIAN_STATES,
  KYB_DOCS,
  SIGNATORY_TITLE,
  docNumberProblem,
  formatDocNumber,
  registrationDocsFor,
  type GstExemptReason,
} from '@controller/lib/kyb/requirements'
import { camel, libIdText, numberLabelText, patchDoc, type KybState, type KybUpload } from './kyb'

// The wizard's Business and GST steps: what KYB needs to know about the business (lib/kyb), checked as the owner types.
// The documents are rendered by the wizard (renderDoc), which runs their automatic check.

const inp = fieldInput
const lbl = fieldLabel
const optionalCls = 'font-normal text-foreground-muted'
const errCls = `mt-1 text-xs break-words ${errorCls}`
const hintCls = 'mt-1 text-xs text-foreground-muted'

interface StepProps {
  value: KybState
  onChange: Dispatch<SetStateAction<KybState>>
  renderDoc: (docType: string, label: string) => ReactNode
}

export function StateSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useTranslations('controller.ecom')
  return <AdminSelect id={id} value={value} onChange={onChange} placeholder={t('onboard.field.pickState')} options={INDIAN_STATES.map(s => ({ value: s, label: s }))} />
}

/** An ID field's message waits until it is left or full, not while it is typed. */
function useLeft() {
  const [left, setLeft] = useState(false)
  return [left, () => setLeft(true)] as const
}

export function BusinessStep({ value: k, onChange, renderDoc }: StepProps) {
  const t = useTranslations('controller.ecom')
  const optional = <span className={optionalCls}>{t('onboard.field.optional')}</span>
  const set = (patch: Partial<KybState>) => onChange(v => ({ ...v, ...patch }))
  const [panLeft, leavePan] = useLeft()
  const panCheck = checkPan(k.pan, k.entityType || null)
  const panError = !!k.pan && !panCheck.ok && (panLeft || k.pan.length >= 10) && panCheck.problem ? libIdText(panCheck.problem, t) : null

  const setEntity = (e: EntityType) =>
    onChange(v => ({
      ...v,
      entityType: e,
      // The usual title follows the type until the owner types their own.
      signatoryDesignation: !v.signatoryDesignation.trim() || (v.entityType && v.signatoryDesignation === SIGNATORY_TITLE[v.entityType]) ? SIGNATORY_TITLE[e] : v.signatoryDesignation,
      regDocType: registrationDocsFor(e).includes(v.regDocType) ? v.regDocType : '',
    }))

  return (
    <div className="space-y-4">
      <Rise i={0}>
        <Card title={t('onboard.business.yourBusiness')}>
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <label htmlFor="biz-name" className={lbl}>
                  {t('onboard.field.legalName')}
                </label>
                <input id="biz-name" className={inp} maxLength={200} value={k.bizName} onChange={e => set({ bizName: e.target.value })} />
                <p className={hintCls}>{t('onboard.business.legalNameHint')}</p>
              </div>
              <div>
                <label htmlFor="biz-trade-name" className={lbl}>
                  {t('onboard.field.tradeName')} {optional}
                </label>
                <input id="biz-trade-name" className={inp} maxLength={200} value={k.tradeName ?? ''} onChange={e => set({ tradeName: e.target.value })} />
                <p className={hintCls}>{t('onboard.business.tradeNameHint')}</p>
              </div>
            </div>
            <div>
              <span className={lbl}>{t('onboard.field.businessType')}</span>
              <ChoiceCards
                ariaLabel={t('onboard.field.businessType')}
                columns="grid-cols-2 xl:grid-cols-5"
                cardClassName="px-3 py-2.5 text-sm"
                value={k.entityType || null}
                onChange={setEntity}
                // Only the first line makes room for the ✓, so a long word has the whole narrow card.
                options={ENTITY_TYPES.map(e => ({ value: e.id, label: <span className="-me-6 block font-medium break-words before:float-end before:h-5 before:w-5">{t(`onboard.entityType.${camel(e.id)}`)}</span> }))}
              />
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={1}>
        <Card title={t('onboard.field.registeredAddress')}>
          <div className="space-y-4">
            <div>
              <label htmlFor="biz-address" className={lbl}>
                {t('onboard.field.address')}
              </label>
              <input
                id="biz-address"
                className={inp}
                maxLength={300}
                autoComplete="street-address"
                placeholder={t('onboard.field.addressPlaceholder')}
                value={k.addrLine}
                onChange={e => set({ addrLine: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="biz-city" className={lbl}>
                  {t('onboard.field.city')}
                </label>
                <input id="biz-city" className={inp} maxLength={100} autoComplete="address-level2" value={k.addrCity} onChange={e => set({ addrCity: e.target.value })} />
              </div>
              <div>
                <label htmlFor="biz-state" className={lbl}>
                  {t('onboard.field.state')}
                </label>
                <StateSelect id="biz-state" value={k.addrState} onChange={addrState => set({ addrState })} />
              </div>
              <div>
                <label htmlFor="biz-pin" className={lbl}>
                  {t('onboard.field.pinCode')}
                </label>
                <input
                  id="biz-pin"
                  className={inp}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="postal-code"
                  value={k.addrPin}
                  onChange={e => {
                    const addrPin = e.target.value.replace(/\D/g, '').slice(0, 6)
                    // The state follows from most PIN codes; one already picked stays.
                    const state = !k.addrState && addrPin.length === 6 ? stateFromPincode(addrPin) : null
                    set({ addrPin, ...(state ? { addrState: state } : {}) })
                  }}
                />
                {k.addrPin.length === 6 && !/^[1-9]/.test(k.addrPin) ? <p className={errCls}>{t('onboard.business.pinZero')}</p> : k.addrPin && k.addrPin.length !== 6 ? <p className={errCls}>{t('onboard.business.pinDigits')}</p> : null}
              </div>
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={2}>
        <Card title={t('onboard.field.signatory')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('onboard.business.signatoryBody')}</p>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <label htmlFor="biz-signatory" className={lbl}>
                {t('onboard.field.fullName')}
              </label>
              <input id="biz-signatory" className={inp} maxLength={120} autoComplete="name" value={k.signatoryName} onChange={e => set({ signatoryName: e.target.value })} />
              {k.entityType === 'proprietor' && <p className={hintCls}>{t('onboard.business.signatoryCheck')}</p>}
            </div>
            <div>
              <label htmlFor="biz-designation" className={lbl}>
                {t('onboard.field.designation')}
              </label>
              <input
                id="biz-designation"
                className={inp}
                maxLength={80}
                placeholder={t('onboard.field.designationPlaceholder')}
                value={k.signatoryDesignation}
                onChange={e => set({ signatoryDesignation: e.target.value })}
              />
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={3}>
        <Card title={t('onboard.field.pan')}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <label htmlFor="biz-pan" className={lbl}>
                {t('onboard.field.pan')}
              </label>
              <input
                id="biz-pan"
                className={inp}
                value={k.pan}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!panError}
                aria-describedby="biz-pan-hint"
                onChange={e => set({ pan: idChars(e.target.value, 10) })}
                onBlur={leavePan}
              />
              {panError ? (
                <p id="biz-pan-hint" className={errCls}>
                  {panError}
                </p>
              ) : (
                <p id="biz-pan-hint" className={hintCls}>
                  {k.entityType === 'proprietor' ? t('onboard.business.ownPan') : t('onboard.business.businessPan')}
                </p>
              )}
            </div>
            {renderDoc('pan_card', t('onboard.kybDoc.panCard.label'))}
          </div>
        </Card>
      </Rise>
    </div>
  )
}

export function GstStep({ value: k, onChange, renderDoc }: StepProps) {
  const t = useTranslations('controller.ecom')
  const optional = <span className={optionalCls}>{t('onboard.field.optional')}</span>
  const set = (patch: Partial<KybState>) => onChange(v => ({ ...v, ...patch }))
  const [gstLeft, leaveGst] = useLeft()
  const [numberLeft, leaveNumber] = useLeft()
  const gstCheck = checkGstin(k.gstNumber, { pan: k.pan, state: k.addrState })
  const gstError = !!k.gstNumber && !gstCheck.ok && (gstLeft || k.gstNumber.length >= 15) && gstCheck.problem ? libIdText(gstCheck.problem, t) : null

  const proofs = registrationDocsFor(k.entityType || null)
  const spec = k.regDocType ? KYB_DOCS[k.regDocType] : null
  const proof: KybUpload | undefined = k.regDocType ? k.kybDocs[k.regDocType] : undefined
  const patchProof = (patch: Partial<KybUpload>) => onChange(v => patchDoc(v, v.regDocType, patch))
  const rawProblem = k.regDocType && numberLeft ? docNumberProblem(k.regDocType, proof?.number) : null
  const numberProblem = rawProblem && libIdText(rawProblem, t)
  const proofLabel = (d: string) => t(`onboard.kybDoc.${camel(d)}.label`)

  return (
    <div className="space-y-4">
      <Rise i={0}>
        <Card title={t('onboard.business.gstTitle')}>
          <div className="space-y-5">
            <div>
              <span className={lbl}>{t('onboard.business.gstQuestion')}</span>
              <ChoiceCards
                ariaLabel={t('onboard.business.gstAria')}
                columns="grid-cols-1 sm:grid-cols-2"
                cardClassName="px-4 py-3"
                value={k.gstRegistered === null ? null : k.gstRegistered ? 'yes' : 'no'}
                onChange={v => set({ gstRegistered: v === 'yes' })}
                options={[
                  { value: 'yes', label: t('onboard.business.gstYes') },
                  { value: 'no', label: t('onboard.business.gstNo'), description: t('onboard.business.gstNoBody') },
                ]}
              />
            </div>

            {k.gstRegistered === true && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div>
                  <label htmlFor="gst-number" className={lbl}>
                    {t('onboard.field.gstin')}
                  </label>
                  <input
                    id="gst-number"
                    className={inp}
                    value={k.gstNumber}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={!!gstError}
                    aria-describedby="gst-number-hint"
                    onChange={e => set({ gstNumber: idChars(e.target.value, 15) })}
                    onBlur={leaveGst}
                  />
                  {gstError ? (
                    <p id="gst-number-hint" className={errCls}>
                      {gstError}
                    </p>
                  ) : (
                    <p id="gst-number-hint" className={hintCls}>
                      {t('onboard.business.gstinHint')}
                    </p>
                  )}
                </div>
                {renderDoc('gst_cert', t('onboard.business.gstCertLabel'))}
              </div>
            )}

            {k.gstRegistered === false && (
              <div className="space-y-4">
                <div>
                  <span className={lbl}>{t('onboard.business.why')}</span>
                  <ChoiceCards<GstExemptReason>
                    ariaLabel={t('onboard.business.whyAria')}
                    columns="grid-cols-1 sm:grid-cols-2"
                    cardClassName="px-4 py-3"
                    value={k.gstExemptReason || null}
                    onChange={gstExemptReason => set({ gstExemptReason })}
                    options={GST_EXEMPT_REASONS.map(r => ({ value: r.id, label: t(`onboard.gstExempt.${camel(r.id)}`) }))}
                  />
                </div>
                {k.gstExemptReason && (
                  <div>
                    <label htmlFor="gst-exempt-note" className={lbl}>
                      {k.gstExemptReason === 'other' ? t('onboard.business.tellWhy') : <>{t('onboard.business.anythingToAdd')} {optional}</>}
                    </label>
                    <textarea
                      id="gst-exempt-note"
                      className={`${inp} h-20 resize-none`}
                      maxLength={500}
                      placeholder={k.gstExemptReason === 'applied' ? t('onboard.business.arnPlaceholder') : undefined}
                      value={k.gstExemptNote}
                      onChange={e => set({ gstExemptNote: e.target.value })}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      </Rise>

      {k.gstRegistered === false && (
        <Rise i={1}>
          <Card title={t('onboard.business.regProof')}>
            <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('onboard.business.regProofBody')}</p>
            <ChoiceCards
              ariaLabel={t('onboard.business.regProof')}
              columns="grid-cols-1 sm:grid-cols-2"
              cardClassName="px-4 py-3"
              value={proofs.includes(k.regDocType) ? k.regDocType : null}
              onChange={regDocType => set({ regDocType })}
              options={proofs.map(d => ({ value: d, label: proofLabel(d), description: t(`onboard.kybDoc.${camel(d)}.hint`) }))}
            />
            {spec && proofs.includes(k.regDocType) && (
              <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="space-y-4">
                  {spec.numberLabel && (
                    <div>
                      <label htmlFor="reg-number" className={lbl}>
                        {numberLabelText(spec.numberLabel, t)}
                      </label>
                      <input
                        id="reg-number"
                        className={inp}
                        maxLength={64}
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        value={proof?.number ?? ''}
                        onChange={e => patchProof({ number: e.target.value.toUpperCase() })}
                        onBlur={e => {
                          leaveNumber()
                          if (e.target.value.trim()) patchProof({ number: formatDocNumber(k.regDocType, e.target.value) })
                        }}
                      />
                      {numberProblem && <p className={errCls}>{numberProblem}</p>}
                    </div>
                  )}
                  {spec.expires && (
                    <div>
                      <span className={lbl}>
                        {t('onboard.field.validUntil')} {optional}
                      </span>
                      <DatePicker
                        aria-label={t('onboard.field.validUntil')}
                        className="w-full"
                        triggerClassName={inp}
                        placeholder={t('onboard.business.pickDate')}
                        min={todayIst()}
                        clearable
                        value={proof?.expiresOn ?? ''}
                        onChange={expiresOn => patchProof({ expiresOn })}
                      />
                    </div>
                  )}
                </div>
                {renderDoc(k.regDocType, proofLabel(k.regDocType))}
              </div>
            )}
          </Card>
        </Rise>
      )}

      <div className={`${noteCls} bg-surface-elevated`}>
        {t('onboard.business.reviewNote', { reviewTime: t('shared.reviewTime') })}
      </div>
    </div>
  )
}
