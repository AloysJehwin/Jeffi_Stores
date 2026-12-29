import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { checkCardAlerts } from '@/lib/dashboards/alerts'
import { verifyCronRequest } from '@/lib/shared/cron-auth'

export const dynamic = 'force-dynamic'

// Panel messages for cards whose number crossed a rule marked to tell (lib/dashboards/alerts).
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const t = await getTranslations('admin.adjust.cardKit.alert')
    // i18n-keys: admin.analytics.m.*
    const ta = await getTranslations('admin.analytics')
    const result = await checkCardAlerts({
      name: (cfg) => {
        const m = cfg.series?.[0]?.measure ?? ''
        return cfg.series?.[0]?.label || (ta.has(`m.${m}`) ? ta(`m.${m}`) : m)
      },
      title: (op, name, limit) => t(op === 'lt' ? 'below' : 'above', { name, limit }),
      message: (value, from, to) => t('message', { value, from, to }),
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error('[cron] card-alerts', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
