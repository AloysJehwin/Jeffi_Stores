// A wallet entry's detail in the reader's language: what it paid for and the units it used.
import { aiFeatureText } from '@/lib/ai/feature-labels'
import type { CodeTranslator } from '@/lib/i18n/code-label'
import { kilo, num, type WalletEntryDetail } from '@/lib/admin/wallet-entry-detail'

type Translator = CodeTranslator & ((key: string, values?: Record<string, string | number>) => string)

export function walletEntryLabel(t: Translator, d: WalletEntryDetail | undefined, note: string | null): string {
  if (!d) return note || '-'
  if (d.labelKey) return t(`walletDetail.${d.labelKey}`)
  if (d.feature) {
    const name = aiFeatureText(t, d.feature)
    return d.prefixed ? t('walletDetail.aiNote', { label: name }) : name
  }
  return d.label || note || '-'
}

/** "28.8k in · 51 out", "1 image", "8 s video", from the entry's unit parts; the English line when it has none. */
export function walletUnitsText(t: Translator, d: WalletEntryDetail | undefined): string {
  if (!d?.unitParts?.length) return d?.units ?? ''
  const key = 'walletDetail.units.'
  return d.unitParts
    .map(({ type, qty }) => {
      switch (type) {
        case 'token_1k_in': return t(`${key}tokensIn`, { amount: kilo(qty * 1000) })
        case 'token_1k_out': return t(`${key}tokensOut`, { amount: kilo(qty * 1000) })
        case 'image': return t(`${key}images`, { count: Number(num(qty)) })
        case 'video_second': return t(`${key}video`, { amount: num(qty) })
        case 'audio_minute': return t(`${key}audio`, { amount: num(qty) })
        case 'tts_1k_chars': return t(`${key}chars`, { amount: kilo(qty * 1000) })
        default: return t(`${key}calls`, { count: Number(num(qty)) })
      }
    })
    .join(' · ')
}
