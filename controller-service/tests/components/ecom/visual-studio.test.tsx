import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import type { SiteEditorHost } from '@/components/site-editor/host'

// An AI change in the studio's visual editor: the line under the box says what it costs, the request carries that price,
// and a refusal's price is the one asked with next. In rupees, or in the currency of the wallet that pays.

const editor = vi.hoisted(() => ({ host: null as unknown }))
vi.mock('@/components/site-editor/SiteEditor', () => ({
  default: ({ host }: { host: SiteEditorHost }) => {
    editor.host = host
    return <p data-testid="note">{host.aiNote}</p>
  },
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/ImageField', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/usePictureDesk', () => ({ SpotDialog: () => null, spotIn: () => null }))

import VisualStudio from '@controller/app/(ecom)/ecom/onboard/_studio/VisualStudio'

const inr = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })
const usd = (amount: number) => ({ amount, currency: 'USD', text: `$${amount.toFixed(2)}` })
const allowance = { free: 'used', helpLeft: 30, correctionsLeft: 0, correctionsPerWeek: 1, correctionPriceInr: 20, correctionUnits: { tweak: 1, page: 5 } }
const ASKED = { blockId: 'b1', ids: ['n1'], instruction: 'Make it warmer' }
const tree = { id: 'n0', type: 'box' }

const answers: { status: number; body: unknown }[] = []
const sent: unknown[] = []

function open(more: Record<string, unknown>) {
  const session = { id: 's1', site_id: 'site-1', theme: null } as any
  render(<VisualStudio session={session} allowance={{ ...allowance, ...more } as any} onClose={vi.fn()} />)
}
const note = () => screen.getByTestId('note').textContent
const paid = (price: string) => `${price} from your AI wallet (no free changes left this week)`

async function change() {
  const host = editor.host as SiteEditorHost
  let result: unknown
  await act(async () => void (result = await host.changeWithAi!({ block: 'b1', label: 'Opening', tree: tree as any, ids: ['n1'], instruction: 'Make it warmer' })))
  return result
}

beforeEach(() => {
  answers.length = 0
  sent.length = 0
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)))
    const { status, body } = answers.shift()!
    return new Response(JSON.stringify(body), { status })
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('VisualStudio: what an AI change costs', () => {
  it.each([
    ['rupees', {}, ['₹20', '₹25'], [{ priceInr: 20 }, { priceInr: 25 }], { priceInr: 25 }],
    ['rupees named with their currency', { correctionPrice: inr(20) }, ['₹20', '₹25'], [{ priceInr: 20, price: { amount: 20, currency: 'INR' } }, { priceInr: 25, price: { amount: 25, currency: 'INR' } }], { priceInr: 25, price: inr(25) }],
    ['the wallet’s own currency', { correctionPrice: usd(0.3) }, ['$0.30', '$0.35'], [{ price: { amount: 0.3, currency: 'USD' } }, { price: { amount: 0.35, currency: 'USD' } }], { price: usd(0.35) }],
  ])('is said, sent and taken from a refusal in %s', async (_name, more, [was, now], [first, next], refusal) => {
    open(more)
    expect(note()).toBe(paid(was))
    answers.push({ status: 409, body: { error: 'The price has changed', code: 'price_changed', ...refusal } })
    expect(await change()).toEqual({ ok: false, error: 'The price has changed' })
    expect(note()).toBe(paid(now))
    answers.push({ status: 200, body: { tree, changed: ['n1'] } })
    expect(await change()).toEqual({ ok: true, tree, changed: ['n1'] })
    expect(sent).toEqual([{ ...ASKED, ...first }, { ...ASKED, ...next }])
  })

  it('names no price while a free change is left, and the price once it is used', async () => {
    open({ correctionsLeft: 1, correctionPrice: usd(0.3) })
    expect(note()).toBe('1 free AI change left this week')
    answers.push({ status: 200, body: { tree, changed: ['n1'], allowance: { ...allowance, correctionPrice: usd(0.3) } } })
    await change()
    expect(sent).toEqual([ASKED])
    expect(note()).toBe(paid('$0.30'))
  })
})
