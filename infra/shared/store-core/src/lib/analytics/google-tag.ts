// Per-store Google tag / Ads conversion settings and the inline gtag bootstrap (Consent Mode v2).
// Pure and isomorphic: used by the root layout, the settings API and the admin form.

export const CONSENT_COOKIE = 'jeffi_consent'
/** ecom.<root>'s Tag Manager container (its own Google Ads account), loaded on top of the bootstrap. */
export const ECOM_GTM_ID = 'GTM-WQP6SN4R'
/** That container for a page of ecom.<root>, by its path. None on a store preview: its address is a key and its title a shop's name, neither is ours to count. */
export const ecomTagManagerId = (pathname: string | null): string | null => (pathname?.startsWith('/store-preview/') ? null : ECOM_GTM_ID)
/** Where ecom.<root> denies storage until the visitor chooses (Google works out the country): the EEA with the EU's
 *  outermost regions and Åland, the UK, Switzerland and Brazil. Visitors elsewhere get no default. */
export const ECOM_CONSENT_REGIONS: readonly string[] = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'AX', 'GF', 'GP', 'MQ', 'MF', 'RE', 'YT', 'GB', 'CH', 'BR',
]

export const GOOGLE_TAG_SETTING_KEYS = [
  'google_tag_id',
  'google_ads_conversion_id',
  'google_ads_conversion_label',
  'google_tag_manager_id',
] as const
export type GoogleTagSettingKey = (typeof GOOGLE_TAG_SETTING_KEYS)[number]

const TAG_ID_RE = /^(GT|G|AW)-[A-Z0-9]{4,20}$/
const CONVERSION_ID_RE = /^AW-\d{6,15}$/
const CONVERSION_LABEL_RE = /^[A-Za-z0-9_-]{6,64}$/
const GTM_ID_RE = /^GTM-[A-Z0-9]{4,12}$/

// The id inside a pasted snippet or URL (gtag/GTM install code, send_to), for the field it belongs to.
const SNIPPET_ID_RE: Record<GoogleTagSettingKey, RegExp> = {
  google_tag_id: /\b((?:GT|G|AW)-[A-Z0-9]{4,20})\b/i,
  google_ads_conversion_id: /\b(AW-\d{6,15})\b/i,
  google_ads_conversion_label: /\bAW-\d{6,15}\/([A-Za-z0-9_-]{6,64})/,
  google_tag_manager_id: /\b(GTM-[A-Z0-9]{4,12})\b/i,
}

function fromSnippet(key: GoogleTagSettingKey, v: string): string {
  if (!/[\s<>'"=?&/]/.test(v)) return v
  return v.match(SNIPPET_ID_RE[key])?.[1] ?? v
}

/** Normalises a setting value; returns an error message when it is not a valid value for the key. Empty clears it. */
export function validateGoogleTagSetting(
  key: GoogleTagSettingKey,
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const pasted = String(raw ?? '').trim()
  if (!pasted) return { ok: true, value: '' }
  const v = fromSnippet(key, pasted)
  if (key === 'google_tag_id') {
    const u = v.toUpperCase()
    if (TAG_ID_RE.test(u)) return { ok: true, value: u }
    return GTM_ID_RE.test(u)
      ? { ok: false, error: 'GTM- is a Tag Manager container ID; enter it under Tag Manager container.' }
      : { ok: false, error: 'Google tag ID must look like GT-XXXXXXX, G-XXXXXXXXXX or AW-123456789.' }
  }
  if (key === 'google_tag_manager_id') {
    const u = v.toUpperCase()
    return GTM_ID_RE.test(u)
      ? { ok: true, value: u }
      : { ok: false, error: 'Tag Manager container ID must look like GTM-XXXXXXX.' }
  }
  if (key === 'google_ads_conversion_id') {
    const u = v.toUpperCase()
    return CONVERSION_ID_RE.test(u)
      ? { ok: true, value: u }
      : { ok: false, error: 'Conversion ID must look like AW-123456789.' }
  }
  return CONVERSION_LABEL_RE.test(v)
    ? { ok: true, value: v }
    : { ok: false, error: 'Conversion label is the part after the slash in send_to, e.g. AbC-D_efG-h12_34-567.' }
}

export function isGoogleTagSettingKey(key: string): key is GoogleTagSettingKey {
  return (GOOGLE_TAG_SETTING_KEYS as readonly string[]).includes(key)
}

/** A store's Tag Manager container to load, or null. Tags inside it follow the Consent Mode defaults. */
export function resolveTagManagerId(raw: string): string | null {
  const r = validateGoogleTagSetting('google_tag_manager_id', raw)
  return r.ok && r.value ? r.value : null
}

export interface GoogleTagConfig {
  /** IDs to `gtag('config', …)`; the first one is the loader id. Empty = load nothing. */
  tagIds: string[]
  /** `send_to` for the Ads purchase conversion, or null. */
  conversionSendTo: string | null
}

/** The tag in the store's own settings, the flagship's too; a store with none loads nothing. */
export function resolveGoogleTag(input: {
  tagId: string
  conversionId: string
  conversionLabel: string
}): GoogleTagConfig {
  const valid = (k: GoogleTagSettingKey, v: string) => {
    const r = validateGoogleTagSetting(k, v)
    return r.ok ? r.value : ''
  }
  const tagId = valid('google_tag_id', input.tagId)
  const conversionId = valid('google_ads_conversion_id', input.conversionId)
  const conversionLabel = valid('google_ads_conversion_label', input.conversionLabel)
  const tagIds = [tagId, conversionId].filter((id, i, a) => id && a.indexOf(id) === i)
  return {
    tagIds,
    conversionSendTo: conversionId && conversionLabel ? `${conversionId}/${conversionLabel}` : null,
  }
}

/**
 * Inline gtag bootstrap. With consentMode, every storage type is denied until the visitor
 * chooses; a stored choice (consent cookie) is applied before any config fires. `regions`
 * (ISO codes) limits that default to visitors Google places there.
 */
export function gtagBootstrapScript(cfg: GoogleTagConfig, consentMode: boolean, regions?: readonly string[]): string {
  const lines = ['window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;']
  if (consentMode) {
    const scope = regions?.length ? `region:${JSON.stringify(regions)},` : ''
    lines.push(
      `gtag('consent','default',{${scope}ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});`,
      "gtag('set','ads_data_redaction',true);window.jeffiConsent=true;",
      `try{var m=document.cookie.match(/(?:^|; )${CONSENT_COOKIE}=([^;]*)/);if(m){var p=decodeURIComponent(m[1]).split('.');if(p[0]==='v1'){var a=p[1]==='1'?'granted':'denied',d=p[2]==='1'?'granted':'denied';gtag('consent','update',{analytics_storage:a,ad_storage:d,ad_user_data:d,ad_personalization:d})}}}catch(e){}`
    )
  }
  lines.push(`window.jeffiAds=${JSON.stringify({ sendTo: cfg.conversionSendTo })};`)
  lines.push("gtag('js',new Date());")
  for (const id of cfg.tagIds) lines.push(`gtag('config',${JSON.stringify(id)});`)
  return lines.join('')
}
