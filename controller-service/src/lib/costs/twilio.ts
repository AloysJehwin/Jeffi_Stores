import { env, missingEnv, type CostFetcher, type CostRow } from './types'

const BASE = 'https://api.twilio.com'

interface UsageRecord { start_date: string; price: string | null; price_unit: string | null }
interface UsagePage { usage_records?: UsageRecord[]; next_page_uri?: string | null; message?: string }

export const twilioFetcher: CostFetcher = {
  source: 'twilio',
  label: 'Twilio',
  covers: 'SMS, WhatsApp and voice usage on the platform account and its subaccounts',
  status() {
    const missing = missingEnv('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN')
    return {
      configured: missing.length === 0,
      missing,
      notes: ['Reads the account Usage Records (total price per day), subaccounts included.'],
      setup: ['Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN for the platform account in the controller secrets.'],
    }
  },
  async fetch(range) {
    const sid = env('TWILIO_ACCOUNT_SID')
    const token = env('TWILIO_AUTH_TOKEN')
    if (!sid || !token) throw new Error('TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN must be set')
    const auth = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`
    const qs = new URLSearchParams({ Category: 'totalprice', StartDate: range.from, EndDate: range.to, IncludeSubaccounts: 'true', PageSize: '1000' })
    let url: string | null = `${BASE}/2010-04-01/Accounts/${sid}/Usage/Records/Daily.json?${qs}`
    const out: CostRow[] = []
    while (url) {
      const res: Response = await fetch(url, { headers: { Authorization: auth } })
      const body = (await res.json().catch(() => ({}))) as UsagePage
      if (!res.ok) throw new Error(`Twilio usage: ${body.message ?? `HTTP ${res.status}`}`)
      for (const r of body.usage_records ?? []) {
        const amount = Number(r.price)
        if (!r.price || !Number.isFinite(amount) || amount === 0) continue
        out.push({ provider: 'twilio', service: 'All Twilio usage', category: 'messaging', day: r.start_date, amount, currency: (r.price_unit || 'usd').toUpperCase() })
      }
      url = body.next_page_uri ? `${BASE}${body.next_page_uri}` : null
    }
    return out
  },
}
