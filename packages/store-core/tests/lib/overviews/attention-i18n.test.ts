import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { attentionText } from '@/lib/overview/attention-text'
import type { AttentionItem } from '@/lib/overview/attention'
import { teamAttention } from '@/lib/overviews/team'
import { taskAttention } from '@/lib/overviews/tasks'
import { returnsAttention } from '@/lib/overviews/returns'
import { delhiveryAttention } from '@/lib/overviews/delhivery'
import { cashSaleAttention } from '@/lib/overviews/cash-sale'

const t = async () => (await getTranslations('admin.core')) as any

async function expectEnglish(items: AttentionItem[], count: number) {
  const translate = await t()
  expect(items).toHaveLength(count)
  for (const item of items) {
    expect(item.i18n, item.key).toBeDefined()
    const text = attentionText(translate, item)
    expect(text.title, item.key).toBe(item.title)
    expect(text.sub, item.key).toBe(item.sub)
  }
}

describe('attention rows from the other overview builders', () => {
  it('words the team rows', async () => {
    await expectEnglish(teamAttention({ admins: 9, active: 8, mfa: 4, no_mfa: 4, idle: 2, certs_expiring: 1, low_recovery: 3 }), 4)
  })

  it('words the task rows, with and without urgent ones', async () => {
    await expectEnglish(taskAttention({ open: 12, overdue: 3, overdue_urgent: 1, due_today: 1, unassigned: 4 }), 3)
    await expectEnglish(taskAttention({ open: 2, overdue: 1, overdue_urgent: 0, due_today: 0, unassigned: 0 }), 1)
  })

  it('words the returns and replacements rows', async () => {
    const snap = { pendingApproval: 2, pendingApprovalStale: 0, awaitingPickup: 1, inTransitBack: 0, pendingInspection: 3, inspectedNotClosed: 1 }
    await expectEnglish(returnsAttention(snap, 'refund'), 4)
    await expectEnglish(returnsAttention({ ...snap, pendingApprovalStale: 2 }, 'replacement'), 4)
  })

  it('words the courier rows', async () => {
    const snap = {
      inTransit: 9, ndr: 2, overdue: 1, awaitingPickupRequest: 3, awaitingPickupStale: 2, missedPickups: 1, failedPickups: 1,
      codUnremitted: 4, codUnremittedValue: 1200, codStale: 2, weightDisputes: 1,
    }
    await expectEnglish(delhiveryAttention(snap), 6)
    await expectEnglish(delhiveryAttention({ ...snap, missedPickups: 0 }).filter(i => i.key === 'pickups'), 1)
  })

  it('words the cash-sale rows, with and without a cancel rate', async () => {
    const current = { bills: 40, sales: 9000, taxable: 8000, gst: 1000, cancelled: 3, cancelledValue: 12345, tradingDays: 20, avgBill: 225, perDay: 450, cancelRate: 0.075 }
    await expectEnglish(cashSaleAttention({ current, unlinkedLines: 4, unlinkedAmount: 5600 }), 2)
    await expectEnglish(cashSaleAttention({ current: { ...current, cancelRate: null }, unlinkedLines: 0, unlinkedAmount: 0 }), 1)
  })
})

describe('attention keys in the overview builders', () => {
  const root = fileURLToPath(new URL('../../../../i18n/messages/', import.meta.url))
  const src = fileURLToPath(new URL('../../../src/lib/overviews/', import.meta.url))
  const locales = readdirSync(root).filter(d => !d.includes('.'))
  const used = new Set<string>()
  for (const file of readdirSync(src).filter(f => f.endsWith('.ts'))) {
    for (const m of readFileSync(src + file, 'utf8').matchAll(/(?:title|sub):\s*(?:[^'`\n]*\?\s*)?['`]([A-Za-z.${}]+\.(?:title|sub|subRate|subNamed))['`]/g)) {
      const key = m[1]
      for (const k of key.includes('${ns}') ? ['returns', 'replacements'].map(ns => key.replace('${ns}', ns)) : [key]) used.add(k)
    }
  }

  it('finds the keys the builders write', () => {
    expect(used.size).toBeGreaterThan(100)
  })

  it.each(locales)('has every key in %s', locale => {
    const catalog = JSON.parse(readFileSync(`${root}${locale}/admin.core.json`, 'utf8'))
    const text = (k: string) => `attention.${k}`.split('.').reduce((o, part) => o?.[part], catalog)
    const missing = [...used].filter(k => typeof text(k) !== 'string')
    expect(missing).toEqual([])
  })
})
