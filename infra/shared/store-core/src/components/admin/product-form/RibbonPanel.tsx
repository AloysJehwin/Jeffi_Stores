'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FormField, SegmentedControl, TextInput } from '@/components/admin/kit'
import AdminSelect from '../AdminSelect'
import { cornerRibbonCls, ribbonPillCls } from '@/components/shared/ribbon-styles'
import { RIBBON_TEXT_MAX, RIBBON_TONES, isRibbonMode, isRibbonTone, type RibbonFields, type RibbonMode, type RibbonTone } from '@/lib/catalog/ribbon'

/**
 * The ribbon on the product's photos and cards: automatic (SALE / the offer), the owner's own text and colour, or none.
 * Posts ribbon_mode, ribbon_text and ribbon_tone; state-only changes call onEdit so autosave sees them.
 */
export default function RibbonPanel({ product, onEdit }: { product?: RibbonFields | null; onEdit: () => void }) {
  const t = useTranslations('admin.commerce.productForm.ribbon')
  const initialMode = product?.ribbon_mode
  const initialTone = product?.ribbon_tone
  const [mode, setMode] = useState<RibbonMode>(isRibbonMode(initialMode) ? initialMode : 'auto')
  const [text, setText] = useState(product?.ribbon_text ?? '')
  const [tone, setTone] = useState<RibbonTone>(isRibbonTone(initialTone) ? initialTone : 'sale')
  const ribbon = mode === 'custom' && text.trim() ? { text: text.trim(), tone } : null

  return (
    <section className="mt-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-foreground">{t('title')}</h3>
      <p className="mt-1 text-xs text-foreground-muted">{t('hint')}</p>
      <input type="hidden" name="ribbon_mode" value={mode} />
      <input type="hidden" name="ribbon_tone" value={tone} />
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <FormField label={t('mode')}>
            <SegmentedControl<RibbonMode>
              ariaLabel={t('mode')}
              value={mode}
              onChange={v => {
                setMode(v)
                onEdit()
              }}
              options={[
                { value: 'auto', label: t('modes.auto') },
                { value: 'custom', label: t('modes.custom') },
                { value: 'none', label: t('modes.none') },
              ]}
            />
          </FormField>
          {mode === 'custom' ? (
            <>
              <FormField label={t('text')} htmlFor="ribbon_text" hint={t('textHint', { max: RIBBON_TEXT_MAX })} required>
                <TextInput
                  id="ribbon_text"
                  name="ribbon_text"
                  value={text}
                  maxLength={RIBBON_TEXT_MAX}
                  required
                  placeholder={t('textPlaceholder')}
                  onChange={e => setText(e.target.value)}
                />
              </FormField>
              <FormField label={t('tone')} htmlFor="ribbon_tone_pick">
                <AdminSelect
                  id="ribbon_tone_pick"
                  ariaLabel={t('tone')}
                  value={tone}
                  onChange={v => {
                    if (!isRibbonTone(v)) return
                    setTone(v)
                    onEdit()
                  }}
                  options={RIBBON_TONES.map(v => ({ value: v, label: t(`tones.${v}`) }))}
                />
              </FormField>
            </>
          ) : (
            <>
              {/* Kept so switching back to custom restores it. */}
              <input type="hidden" name="ribbon_text" value={text} />
              <p className="text-xs text-foreground-muted">{mode === 'auto' ? t('autoHint') : t('noneHint')}</p>
            </>
          )}
        </div>
        {ribbon && (
          <div className="min-w-0">
            <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('preview')}</p>
            <div className="grid grid-cols-2 gap-3">
              <figure className="min-w-0">
                <div className="relative aspect-square overflow-hidden rounded-lg border border-border-default bg-surface">
                  <div className={cornerRibbonCls(ribbon)}>{ribbon.text}</div>
                </div>
                <figcaption className="mt-1 text-xs text-foreground-muted">{t('previewPage')}</figcaption>
              </figure>
              <figure className="min-w-0">
                <div className="relative aspect-[5/3] overflow-hidden rounded-lg border border-border-default bg-surface">
                  <div className={`${ribbonPillCls(ribbon)} absolute start-2 top-2 px-2 py-0.5 rounded-full text-xs font-semibold`}>{ribbon.text}</div>
                </div>
                <figcaption className="mt-1 text-xs text-foreground-muted">{t('previewCard')}</figcaption>
              </figure>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
