// Names for the network an OAuth return reports (provider= or network=), so a failure toast says which one failed.
export const OAUTH_NETWORK_NAMES: Record<string, string> = {
  meta: 'Facebook / Instagram',
  facebook: 'Facebook',
  instagram: 'Instagram',
  gbp: 'Business Profile',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  x: 'X',
  google: 'Google Merchant Center',
  google_ads: 'Google Ads',
  google_sheets: 'Google Sheets',
  amazon: 'Amazon Seller',
  amazon_ads: 'Amazon Ads',
  meta_ads: 'Meta Ads',
  flipkart: 'Flipkart',
}

export function oauthNetworkName(code: string | null | undefined, fallback: string): string {
  return (code && OAUTH_NETWORK_NAMES[code]) || fallback
}

// "Could not connect YouTube. <reason>" for a known error code, else the provider's own text after a colon.
export function oauthFailureText(name: string, error: string | null | undefined, reasons: Record<string, string> = {}): string {
  const e = error ?? ''
  if (reasons[e]) return `Could not connect ${name}. ${reasons[e]}`
  if (!e) return `Could not connect ${name}.`
  let text = e
  try {
    text = decodeURIComponent(e)
  } catch {}
  return `Could not connect ${name}: ${text}`
}
