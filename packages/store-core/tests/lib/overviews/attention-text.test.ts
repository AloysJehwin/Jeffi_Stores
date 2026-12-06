import { describe, expect, it } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { attentionText } from '@/lib/overview/attention-text'
import { ordersAttention } from '@/lib/overviews/orders'
import { reviewFormAttention, toFormRow, toReviewFormState } from '@/lib/overviews/review-forms'

const t = async () => (await getTranslations('admin.core')) as any

describe('attentionText', () => {
  it('words an item from its keys and values', async () => {
    const text = attentionText(await t(), {
      title: 'x',
      i18n: { title: 'orders.lateToShip.title', sub: 'orders.lateToShip.sub', params: { count: 1, days: 2 } },
    })
    expect(text).toEqual({ title: '1 order past the 2-day dispatch window', sub: 'Confirmed or processing and not shipped yet' })
  })

  it("keeps the builder's English with no keys, or keys the catalog lacks", async () => {
    expect(attentionText(await t(), { title: 'Late', sub: 'Soon' })).toEqual({ title: 'Late', sub: 'Soon' })
    expect(attentionText(await t(), { title: 'Late', i18n: { title: 'nope.missing' } })).toEqual({ title: 'Late', sub: undefined })
  })

  it('renders every key the orders and review-forms builders write, to the English they also carry', async () => {
    const translate = await t()
    const orders = ordersAttention(
      { toConfirm: 3, toConfirmStale: 3, oldestPending: null, toShip: 5, lateToShip: 2, cancelRequests: 1, returnRequests: 4, overdueDelivery: 2, unpaidPrepaid: 1 },
      2,
    )
    const forms = reviewFormAttention(
      toReviewFormState({ active: 3, pending: 2, no_coupon: 1, oldest_pending: '2026-10-10T00:00:00Z' }),
      [toFormRow({ id: 'f1', is_active: true, submissions: 0, pending: 2 })],
      Date.parse('2026-10-14T00:00:00Z'),
    )
    expect(orders).toHaveLength(6)
    expect(forms).toHaveLength(3)
    for (const item of [...orders, ...forms]) {
      expect(item.i18n, item.key).toBeDefined()
      const text = attentionText(translate, item)
      expect(text.title, item.key).toBe(item.title)
      expect(text.sub, item.key).toBe(item.sub)
    }
  })
})
