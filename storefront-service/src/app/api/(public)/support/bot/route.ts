import { NextRequest, NextResponse } from 'next/server'
import { getLocale } from 'next-intl/server'
import { getTranslator } from '@jeffi/i18n/load'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { fetchUserOrders, getBotPayload } from '@/lib/shared/support-bot'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { getAppRegion } from '@/lib/i18n/store-formatters'

export async function GET(request: NextRequest) {
  const authUser = await authenticateAnyUser(request)
  if (!authUser) {
    return NextResponse.json({
      reply: null,
      payload: { type: 'text', text: 'your session has expired. please log in again to use support chat.' },
    })
  }

  const msg = request.nextUrl.searchParams.get('msg') || ''
  if (!msg.trim()) {
    return NextResponse.json({ reply: null, payload: { type: 'text', text: 'please select a topic to get started.' } })
  }

  try {
    const orders = await fetchUserOrders(authUser.userId)
    // A store abroad's bot words delivery neutrally (postcodes, not pincodes).
    const region = await getAppRegion().catch(() => null)
    const t = await getTranslator(await getLocale().catch(() => null), 'messaging', region)
    const payload = getBotPayload(msg, orders, [], t, await currentBrandNameAsync(), region?.isIndia ?? true)
    return NextResponse.json({ payload })
  } catch {
    return NextResponse.json({
      payload: {
        type: 'text_actions',
        text: 'having a bit of trouble fetching your data right now.',
        actions: [
          { label: 'Try Again', query: msg },
          { label: 'Talk to Agent', query: 'connect to agent' },
        ],
      },
    })
  }
}
