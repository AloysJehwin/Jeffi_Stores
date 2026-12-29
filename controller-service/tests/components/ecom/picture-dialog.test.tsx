import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

// Choosing a picture for a Showcase: a free photo found and copied, one made by AI at the price shown, or the owner's
// own file; a place for their work takes only the last.

import PictureDialog from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/PictureDialog'
import ImageField from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/ImageField'

const photo = { id: 'pexels:1', thumb: 'https://images.pexels.com/1.jpeg?w=480', width: 1920, height: 1280, alt: 'Brownies', by: 'S. Iyer', source: 'pexels', pageUrl: 'https://www.pexels.com/photo/1/' }
const credit = { name: 'S. Iyer', url: null, source: 'pexels', pageUrl: photo.pageUrl }
const answers: Record<string, { status?: number; body: unknown; after?: Promise<void> }> = {}
const calls: { url: string; method: string; body: any }[] = []
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  calls.length = 0
  for (const k of Object.keys(answers)) delete answers[k]
  answers['GET pictures'] = { body: { photos: [photo] } }
  answers['POST pictures'] = { body: { url: 'https://cdn.test/stock/pexels-1.webp', alt: 'Brownies', credit } }
  answers['GET generate'] = { body: { priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: true, balanceInr: 90 } }
  answers['POST generate'] = { body: { url: 'https://cdn.test/made.webp', alt: 'brownies on a board', chargedInr: 20 } }
  answers['POST upload'] = { body: { url: 'https://cdn.test/mine.webp' } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
    const a = answers[`${method} ${url.split('?')[0].split('/').pop()}`]
    await a?.after
    return json(a?.status ?? 200, a?.body ?? {})
  }))
})
afterEach(() => vi.unstubAllGlobals())

const open = (over: Partial<Parameters<typeof PictureDialog>[0]> = {}) => {
  const onPick = vi.fn().mockResolvedValue(true)
  const onClose = vi.fn()
  render(<PictureDialog subject="Brownies" uploadKind="service" siteId="s-1" onPick={onPick} onClose={onClose} {...over} />)
  return { onPick, onClose }
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const openAi = (over: Partial<Parameters<typeof PictureDialog>[0]> = {}) => {
  const r = open(over)
  fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
  return r
}
const paid = () => calls.filter(c => c.method === 'POST' && c.url.endsWith('/generate')).length

describe('PictureDialog', () => {
  it('searches for the place’s subject at once, and puts the chosen photo in with its credit', async () => {
    const { onPick, onClose } = open({ shape: 'square' })
    fireEvent.click(await screen.findByRole('button', { name: 'Use this photo: Brownies' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(calls[0].url).toContain('q=Brownies&shape=square')
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ q: 'Brownies', shape: 'square', id: 'pexels:1' })
    expect(onPick).toHaveBeenCalledWith({ image: 'https://cdn.test/stock/pexels-1.webp', alt: 'Brownies', credit })
    expect(screen.getByRole('link', { name: 'S. Iyer on Pexels' }).getAttribute('href')).toBe(photo.pageUrl)
  })

  it('searches again for the owner’s words, and helps when nothing is found or the search is down', async () => {
    open()
    await screen.findByRole('button', { name: /Use this photo/ })
    const box = screen.getByRole('searchbox', { name: 'What should the photo show?' })
    answers['GET pictures'] = { body: { photos: [] } }
    fireEvent.change(box, { target: { value: 'zzz' } })
    fireEvent.submit(box)
    expect(await screen.findByText(/Try a simpler word in English/)).toBeTruthy()
    answers['GET pictures'] = { status: 503, body: {} }
    fireEvent.submit(box)
    expect(await screen.findByText(/Photo search is not answering/)).toBeTruthy()
  })

  it('stays open with the reason when the picture can’t be saved', async () => {
    const { onClose } = open({ onPick: vi.fn().mockResolvedValue(false) })
    fireEvent.click(await screen.findByRole('button', { name: /Use this photo/ }))
    expect(await screen.findByText(/could not be saved to your page/)).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('makes one at the price shown, keeps it to use, and has it again when opened later', async () => {
    const { onPick } = open({ siteId: 's-made' })
    fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
    expect(await screen.findByText(/₹20 from your wallet, charged only when the picture is ready\. Your balance: ₹90/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make it for ₹20' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use this picture' }))
    await waitFor(() => expect(onPick).toHaveBeenCalledWith({ image: 'https://cdn.test/made.webp', alt: 'brownies on a board' }))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ siteId: 's-made', words: 'Brownies', shape: 'landscape', priceInr: 20 })
    open({ siteId: 's-made' })
    fireEvent.click(screen.getAllByRole('tab', { name: 'Make with AI' })[1])
    expect(screen.getAllByRole('button', { name: 'Use this picture' })).toHaveLength(2)
  })

  it('then uses it with the big button; another one is made only from the quiet button, and both stay', async () => {
    const { onPick } = openAi({ siteId: 's-two' })
    fireEvent.click(await screen.findByRole('button', { name: 'Make it for ₹20' }))
    await screen.findByRole('button', { name: 'Use this picture' })
    expect(screen.queryByRole('button', { name: 'Make it for ₹20' })).toBeNull()
    let finish = () => {}
    answers['POST generate'] = { body: { url: 'https://cdn.test/second.webp', alt: 'a second try' }, after: new Promise(r => (finish = r)) }
    fireEvent.click(button('Make another for ₹20'))
    await waitFor(() => expect(button('Making your picture…').disabled).toBe(true))
    expect(button('Use this picture').disabled).toBe(true)
    finish()
    await waitFor(() => expect(button('Use this picture').disabled).toBe(false))
    expect(paid()).toBe(2)
    expect(screen.getByRole('radio', { name: 'Picture 1 of 2' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: 'Picture 2 of 2' }))
    fireEvent.click(button('Use this picture'))
    await waitFor(() => expect(onPick.mock.calls).toEqual([[{ image: 'https://cdn.test/made.webp', alt: 'brownies on a board' }]]))
    expect(paid()).toBe(2)
  })

  it('offers what was made for another place, but chooses none of it', async () => {
    openAi({ siteId: 's-places' })
    fireEvent.click(await screen.findByRole('button', { name: 'Make it for ₹20' }))
    await screen.findByRole('button', { name: 'Use this picture' })
    cleanup()
    const { onPick } = openAi({ siteId: 's-places', subject: 'Bread' })
    expect(await screen.findByRole('button', { name: 'Make it for ₹20' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Use this picture' })).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: 'Earlier' })).getByRole('radio', { name: 'Picture 1 of 1', checked: false }))
    fireEvent.click(button('Use this picture'))
    await waitFor(() => expect(onPick).toHaveBeenCalledWith({ image: 'https://cdn.test/made.webp', alt: 'brownies on a board' }))
  })

  it('shows one still being made when it opens again, and doesn’t pay for a second', async () => {
    let finish = () => {}
    answers['POST generate'].after = new Promise(r => (finish = r))
    openAi({ siteId: 's-slow' })
    fireEvent.click(await screen.findByRole('button', { name: 'Make it for ₹20' }))
    await waitFor(() => expect(paid()).toBe(1))
    cleanup()
    openAi({ siteId: 's-slow' })
    expect(button('Making your picture…').disabled).toBe(true)
    finish()
    expect((await screen.findByRole('button', { name: 'Use this picture' }) as HTMLButtonElement).disabled).toBe(false)
    expect(paid()).toBe(1)
  })

  it('asks for money instead of making one the wallet can’t pay for, and goes on once there is some', async () => {
    answers['GET generate'] = { body: { priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: false, balanceInr: 4 } }
    openAi()
    expect(await screen.findByText('Your wallet does not have ₹20 for a picture yet.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Add money to your wallet' }).getAttribute('href')).toBe('/dashboard/wallet')
    expect(screen.queryByRole('button', { name: 'Make it for ₹20' })).toBeNull()
    answers['GET generate'] = { body: { priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: true, balanceInr: 104 } }
    fireEvent.focus(window)
    expect((await screen.findByRole('button', { name: 'Make it for ₹20' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('makes nothing without words or a price, and the button still leads on', async () => {
    answers['GET generate'] = { status: 503, body: {} }
    openAi({ siteId: 's-none' })
    fireEvent.click(button('Make with AI'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be checked, so nothing was charged/)
    answers['GET generate'] = { body: { priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: true } }
    fireEvent.click(button('Make with AI'))
    const make = await screen.findByRole('button', { name: 'Make it for ₹20' })
    const words = screen.getByRole('textbox', { name: 'What should the picture show?' })
    fireEvent.change(words, { target: { value: ' ' } })
    fireEvent.click(make)
    expect(document.activeElement).toBe(words)
    expect(paid()).toBe(0)
  })

  it('shows a changed price and waits for another press', async () => {
    answers['POST generate'] = { status: 409, body: { code: 'price_changed', priceInr: 25 } }
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Make it for ₹20' }))
    expect(await screen.findByText(/The price is now ₹25/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make it for ₹25' })).toBeTruthy()
  })

  it('in a wallet of another currency it says, sends and refuses the price in that currency, never in rupees', async () => {
    const usd = (amount: number) => ({ amount, currency: 'USD', text: `$${amount.toFixed(2)}` })
    answers['GET generate'] = { body: { price: usd(0.25), balance: usd(4.1), topUpUrl: '/dashboard/wallet', canPay: true } }
    answers['POST generate'] = { status: 409, body: { code: 'price_changed', price: usd(0.3) } }
    openAi({ siteId: 's-usd' })
    expect(await screen.findByText(/^\$0\.25 from your wallet, .*Your balance: \$4\.10\.$/)).toBeTruthy()
    fireEvent.click(button('Make it for $0.25'))
    expect(await screen.findByText(/The price is now \$0\.30/)).toBeTruthy()
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ siteId: 's-usd', words: 'Brownies', shape: 'landscape', price: { amount: 0.25, currency: 'USD' } })
    answers['POST generate'] = { status: 402, body: { code: 'wallet_low', price: usd(0.3), balance: usd(0.1) } }
    fireEvent.click(button('Make it for $0.30'))
    expect(await screen.findByText('Your wallet does not have $0.30 for a picture yet.')).toBeTruthy()
    expect(screen.getByText(/Your balance: \$0\.10\.$/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('₹')
  })

  it('reads rupees the same once the answer names the currency too', async () => {
    const inr = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })
    answers['GET generate'] = { body: { priceInr: 20, price: inr(20), balanceInr: 90, balance: inr(90), topUpUrl: '/dashboard/wallet', canPay: true } }
    openAi({ siteId: 's-inr' })
    expect(await screen.findByText(/^₹20 from your wallet, .*Your balance: ₹90\.$/)).toBeTruthy()
    fireEvent.click(button('Make it for ₹20'))
    await screen.findByRole('button', { name: 'Use this picture' })
    expect(calls.find(c => c.method === 'POST')!.body).toMatchObject({ priceInr: 20, price: { amount: 20, currency: 'INR' } })
  })

  it('needs the site’s draft before making one', () => {
    open({ siteId: null })
    fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
    expect(screen.getByText(/Fill in your business name and site address first/)).toBeTruthy()
  })

  it('takes only the owner’s own file for their work', async () => {
    const { onPick } = open({ own: true, uploadKind: 'work' })
    expect(screen.queryByRole('tab')).toBeNull()
    expect(calls).toHaveLength(0)
    const file = new File([new Uint8Array(4)], 'a.png', { type: 'image/png' })
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })
    await waitFor(() => expect(onPick).toHaveBeenCalledWith({ image: 'https://cdn.test/mine.webp' }))
  })
})

describe('ImageField', () => {
  it('opens the dialog for a picture that may come from anywhere, and takes a picture off', async () => {
    const onPicture = vi.fn()
    const onChange = vi.fn()
    render(<ImageField value="https://cdn.test/a.webp" onChange={onChange} onPicture={onPicture} subject="Brownies" kind="service" label="Picture" siteId="s-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Picture' }))
    expect(onChange).toHaveBeenCalledWith(null)
    fireEvent.click(screen.getByRole('button', { name: 'Change: Picture' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use this photo: Brownies' }))
    await waitFor(() => expect(onPicture).toHaveBeenCalledWith(expect.objectContaining({ credit })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
