// A wallet entry's detail in the reader's language: what it paid for and the units it used.
import { aiFeatureText } from '@/lib/ai/feature-labels'
import { codeLabel, type CodeTranslator } from '@/lib/i18n/code-label'
import type { WalletEntryDetail } from '@/lib/admin/wallet-entry-detail'

// Here, not in wallet-entry-detail (server code), so the admin's client wallet page can import them.
export const kilo = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(n)))
export const num = (n: number) => String(Math.round(n * 10) / 10)

type Translator = CodeTranslator & ((key: string, values?: Record<string, string | number>) => string)

// i18n-keys: admin.core.walletDetail.entry.*
// i18n-keys: admin.core.walletDetail.channels.*
// i18n-keys: admin.core.walletDetail.status.*
// i18n-keys: admin.core.audit.logKind.*
const NAMED_PREFIX = { kind: 'audit.logKind', channel: 'walletDetail.channels', category: 'walletDetail.entry' } as const

export function walletEntryLabel(t: Translator, d: WalletEntryDetail | undefined, note: string | null): string {
  if (!d) return note || '-'
  if (d.labelKey) return t(`walletDetail.${d.labelKey}`)
  if (d.feature) {
    const name = aiFeatureText(t, d.feature)
    return d.prefixed ? t('walletDetail.aiNote', { label: name }) : name
  }
  if (d.named) return codeLabel(t, NAMED_PREFIX[d.named.from], d.named.code, d.label || note || '-')
  return d.label || note || '-'
}

/** A delivery or usage status (`delivered`, `ok`, `unpaid`) in the reader's language; an unknown one is spelled out. */
export const walletStatusText = (t: CodeTranslator, status: string): string => codeLabel(t, 'walletDetail.status', status)

/** A messaging channel (`sms`, `whatsapp`) in the reader's language. */
export const walletChannelText = (t: CodeTranslator, channel: string): string => codeLabel(t, 'walletDetail.channels', channel)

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
