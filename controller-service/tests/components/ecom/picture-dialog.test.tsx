import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

// Choosing a picture for a Showcase: a free photo found and copied, one made by AI at the price shown, or the owner's
// own file; a place for their work takes only the last.

import PictureDialog from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/PictureDialog'
import ImageField from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/ImageField'

const photo = { id: 'pexels:1', thumb: 'https://images.pexels.com/1.jpeg?w=480', width: 1920, height: 1280, alt: 'Brownies', by: 'S. Iyer', source: 'pexels', pageUrl: 'https://www.pexels.com/photo/1/' }
const credit = { name: 'S. Iyer', url: null, source: 'pexels', pageUrl: photo.pageUrl }
const answers: Record<string, { status?: number; body: unknown }> = {}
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

  it('asks for money before making one the wallet can’t pay for', async () => {
    answers['GET generate'] = { body: { priceInr: 20, topUpUrl: '/dashboard/wallet', canPay: false, balanceInr: 4 } }
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
    expect(await screen.findByText('Your wallet does not have ₹20 for a picture yet.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Add money to your wallet' }).getAttribute('href')).toBe('/dashboard/wallet')
    expect((screen.getByRole('button', { name: 'Make it for ₹20' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a changed price and waits for another press', async () => {
    answers['POST generate'] = { status: 409, body: { code: 'price_changed', priceInr: 25 } }
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Make with AI' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Make it for ₹20' }))
    expect(await screen.findByText(/The price is now ₹25/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make it for ₹25' })).toBeTruthy()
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
