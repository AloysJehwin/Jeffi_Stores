import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))

import AiMediaButton, { type AiImagePick } from '@/components/admin/ai/AiMediaButton'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'

const AI = ['social:write', 'catalog_enrichment:write']
const pic = (name: string): AiImagePick => ({ url: `https://cdn/${name}.png`, width: 1024, height: 1024, galleryId: `g-${name}` })

type Picks = { onPick: (image: AiImagePick) => void } | { onPickMany: (images: AiImagePick[]) => void; max: number }
const ui = (picks: Picks, scopes = AI, usageRef?: string) => (
  <AdminScopesProvider role="staff" scopes={scopes}>
    <AiMediaButton feature="social_image" sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]} defaultPrompt="a red bolt" usageRef={usageRef} {...picks} />
  </AdminScopesProvider>
)
function mount(scopes = AI, onPick = vi.fn()) {
  render(ui({ onPick }, scopes))
  return onPick
}

let fetchMock: ReturnType<typeof vi.fn>
// What each round answers with, in turn; the last one repeats.
let rounds: (() => Response | Promise<Response>)[]
const made = (names: string[], priceInr = 2) => () => new Response(JSON.stringify({ images: names.map(pic), priceInr, usageId: 'u1' }))
const generated = () => fetchMock.mock.calls.filter(([u]) => u === '/api/admin/ai/image').length

beforeEach(() => {
  showToast.mockClear()
  rounds = [made(['x'])]
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).startsWith('/api/admin/ai/price')) return new Response(JSON.stringify({ priceInr: 2.5, unitType: 'image' }))
    if (url !== '/api/admin/ai/image') return new Response('{}')
    return (rounds.length > 1 ? rounds.shift()! : rounds[0])()
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const open = () => fireEvent.click(button(/AI image/))
// The X; the footer has a Close of its own until there is something to use.
const close = () => fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
/** Opens the pop-up and makes one round. */
async function round(use: string | RegExp = 'Use this picture') {
  open()
  fireEvent.click(button('Generate'))
  await waitFor(() => expect(button(use).disabled).toBe(false))
}
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLButtonElement

describe('AiMediaButton', () => {
  it('is hidden without the area write scope or the AI scope', () => {
    mount(['catalog_enrichment:write'])
    expect(screen.queryByRole('button', { name: /AI image/ })).toBeNull()
    cleanup()
    mount(['social:write'])
    expect(screen.queryByRole('button', { name: /AI image/ })).toBeNull()
  })

  it('shows the price first, generates, shows the charge; then the big button uses the picture and never generates', async () => {
    const onPick = mount()
    open()
    expect(await screen.findByTestId('ai-price')).toHaveProperty('textContent', expect.stringContaining('₹2.50'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/ai/price?feature=social_image&quality=standard', expect.anything())

    const main = button('Generate')
    fireEvent.click(main)
    expect(await screen.findByTestId('ai-charge')).toHaveProperty('textContent', expect.stringContaining('₹2.00'))
    const [, init] = fetchMock.mock.calls.find(([u]) => u === '/api/admin/ai/image')!
    expect(JSON.parse(init.body)).toMatchObject({ feature: 'social_image', prompt: 'a red bolt', width: 1024, height: 1024, n: 1, quality: 'standard' })
    expect(screen.getByText('1024 × 1024 px')).toBeTruthy()

    // The very button that was pressed to generate.
    expect(main.textContent).toBe('Use this picture')
    fireEvent.click(main)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith(pic('x'))
    expect(showToast).toHaveBeenCalledWith('Image added', 'success')
    expect(generated()).toBe(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('generates again only from the quiet button with its price, once, and keeps the pictures of earlier rounds', async () => {
    let finish: (r: Response) => void = () => {}
    rounds = [made(['a', 'b']), () => new Promise<Response>(r => (finish = r))]
    const onPick = mount()
    await round()
    fireEvent.click(await screen.findByRole('button', { name: 'Generate again for ₹2.50' }))
    // Both wait for the round, so a second press can't pay twice.
    expect(button('Use this picture').disabled).toBe(true)
    expect(button('Generating…').disabled).toBe(true)
    fireEvent.click(button('Generating…'))
    finish(made(['c'])())
    await waitFor(() => expect(button('Use this picture').disabled).toBe(false))
    expect(generated()).toBe(2)

    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(radio('Picture 1 of 3').getAttribute('aria-checked')).toBe('true')
    expect(within(screen.getByRole('group', { name: 'Earlier' })).getAllByRole('radio')).toHaveLength(2)
    fireEvent.change(screen.getByDisplayValue('a red bolt'), { target: { value: 'a blue nut' } })
    fireEvent.click(radio('Picture 3 of 3'))
    fireEvent.click(button('Use this picture'))
    expect(onPick.mock.calls).toEqual([[pic('b')]])
  })

  it('chooses with a click or the arrow keys, without closing', async () => {
    rounds = [made(['a', 'b', 'c'])]
    const onPick = mount()
    await round()
    fireEvent.click(radio('Picture 2 of 3'))
    expect(radio('Picture 1 of 3').getAttribute('aria-checked')).toBe('false')
    radio('Picture 2 of 3').focus()
    fireEvent.keyDown(radio('Picture 2 of 3'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(radio('Picture 3 of 3'))
    expect(radio('Picture 3 of 3').getAttribute('aria-checked')).toBe('true')
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.click(button('Use this picture'))
    expect(onPick).toHaveBeenCalledWith(pic('c'))
  })

  it('uses a picture at once on a double click', async () => {
    rounds = [made(['a', 'b'])]
    const onPick = mount()
    await round()
    fireEvent.doubleClick(radio('Picture 2 of 2'))
    expect(onPick.mock.calls).toEqual([[pic('b')]])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('hands several over in one call, in the order they were ticked, and no more than there is room for', async () => {
    rounds = [made(['a', 'b', 'c'])]
    const onPickMany = vi.fn()
    render(ui({ onPickMany, max: 2 }))
    await round()
    expect(screen.getByText('Tick the ones you want, up to 2.')).toBeTruthy()
    const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLButtonElement
    expect(box('Picture 1 of 3').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(box('Picture 1 of 3'))
    // Nothing ticked: the big button leads to the pictures.
    fireEvent.click(button('Choose a picture'))
    expect(document.activeElement).toBe(box('Picture 1 of 3'))
    fireEvent.click(box('Picture 3 of 3'))
    fireEvent.click(box('Picture 1 of 3'))
    expect(box('Picture 2 of 3').disabled).toBe(true)
    fireEvent.click(button('Use 2 pictures'))
    expect(onPickMany.mock.calls).toEqual([[[pic('c'), pic('a')]]])
    expect(showToast).toHaveBeenCalledWith('2 images added', 'success')
    // They are still there next time, but not ticked, so none goes in twice by accident.
    open()
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(3)
    expect(generated()).toBe(1)
  })

  it('keeps a picture that is finished after the pop-up was closed', async () => {
    let finish: (r: Response) => void = () => {}
    rounds = [() => new Promise<Response>(r => (finish = r))]
    const onPick = mount()
    open()
    fireEvent.click(button('Generate'))
    close()
    // Opened while it runs, it can't be paid for a second time.
    open()
    expect(button('Generating…').disabled).toBe(true)
    close()
    finish(made(['x'])())
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Your picture is ready.', 'success'))
    open()
    // The focus starts on the pop-up itself: in the form it would scroll past the picture.
    await new Promise(r => setTimeout(r, 0))
    expect(document.activeElement!.getAttribute('tabindex')).toBe('-1')
    fireEvent.click(button('Use this picture'))
    expect(onPick).toHaveBeenCalledWith(pic('x'))
    expect(generated()).toBe(1)
  })

  it('says where a picture went when its field is gone', async () => {
    let finish: (r: Response) => void = () => {}
    rounds = [() => new Promise<Response>(r => (finish = r))]
    const { unmount } = render(ui({ onPick: vi.fn() }))
    open()
    fireEvent.click(button('Generate'))
    unmount()
    finish(made(['x'])())
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Your picture is ready. It is in the gallery.', 'success'))
  })

  it('leaves the earlier pictures usable when a round fails or can’t be paid', async () => {
    rounds = [
      made(['a']),
      () => new Response(JSON.stringify({ error: 'The model is busy' }), { status: 503 }),
      () => new Response(JSON.stringify({ balanceInr: 1, neededInr: 2.5 }), { status: 402 }),
    ]
    const onPick = mount()
    await round()
    fireEvent.click(await screen.findByRole('button', { name: /Generate again/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('The model is busy')
    fireEvent.click(button(/Generate again/))
    expect(await screen.findByText('Top up')).toBeTruthy()
    fireEvent.click(button('Use this picture'))
    expect(onPick).toHaveBeenCalledWith(pic('a'))
  })

  it('starts afresh for another record, but not when a new one gets its id', async () => {
    const onPick = vi.fn()
    const { rerender } = render(ui({ onPick }))
    await round()
    close()
    rerender(ui({ onPick }, AI, 'post-1'))
    open()
    expect(button('Use this picture')).toBeTruthy()
    rerender(ui({ onPick }, AI, 'post-2'))
    expect(button('Generate')).toBeTruthy()
  })

  it('says what is missing without a prompt', () => {
    mount()
    open()
    fireEvent.change(screen.getByDisplayValue('a red bolt'), { target: { value: ' ' } })
    fireEvent.click(button('Generate'))
    expect(screen.getByRole('alert').textContent).toBe('Describe what you want (a sentence works).')
    expect(generated()).toBe(0)
  })

  it('offers a wallet top-up on a 402', async () => {
    rounds = [() => new Response(JSON.stringify({ error: 'Insufficient', balanceInr: 1, neededInr: 2.5, topUpUrl: '/admin/wallet' }), { status: 402 })]
    mount()
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Generate' }))
    await waitFor(() => expect(screen.getByText('Top up')).toBeTruthy())
    expect(screen.getByText('Top up').getAttribute('href')).toBe('/admin/wallet')
  })
})
