import 'server-only'
import type { Period } from '@/lib/overview/period'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import type { LiveOverview } from '@/lib/google-ads/live-report'
import { readMetaAdsConfig } from '@/lib/meta-ads/client'
import { loadEcomReport } from '@controller/lib/marketing/google-ads/report'
import { loadEcomMetaReport, type EcomMetaOverview } from '@controller/lib/marketing/meta-ads/report'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import type { Cost, CostGap } from './model'

// What our ads cost in these days, asked at the platforms: we keep no copy. No answer is a gap, never 0.

const PATIENCE_MS = 12_000

interface Spend {
  amount: number
  currency: string | null | undefined
}

const google = async (p: Period): Promise<Spend> => {
  const r = (await loadEcomReport('overview', p)) as LiveOverview
  return { amount: r.kpis.cost, currency: r.account?.currency_code }
}
const meta = async (p: Period): Promise<Spend> => {
  const [r, cfg] = await Promise.all([loadEcomMetaReport('overview', p) as Promise<EcomMetaOverview>, readMetaAdsConfig(ECOM_SOCIAL_OWNER)])
  return { amount: r.kpis.spend, currency: cfg?.currency }
}

async function ask(from: () => Promise<Spend>, gap: CostGap): Promise<Cost> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const s = await Promise.race([from(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('no answer in time')), PATIENCE_MS) })])
    if (!s.amount) return { paise: 0, gaps: [] }
    return s.currency && s.currency !== DEFAULT_CURRENCY ? { paise: 0, gaps: ['ads_currency'] } : { paise: Math.round(s.amount * 100), gaps: [] }
  } catch (e) {
    // An account that was never connected spends nothing.
    if (e instanceof IntegrationNotConnectedError) return { paise: 0, gaps: [] }
    console.warn(`[new-stores] ${gap} has no figure:`, (e as Error)?.message)
    return { paise: 0, gaps: [gap] }
  } finally {
    clearTimeout(timer)
  }
}

export async function adSpend(p: Period): Promise<Cost> {
  const [g, m] = await Promise.all([ask(() => google(p), 'google_ads'), ask(() => meta(p), 'meta_ads')])
  return { paise: g.paise + m.paise, gaps: [...new Set([...g.gaps, ...m.gaps])] }
}
