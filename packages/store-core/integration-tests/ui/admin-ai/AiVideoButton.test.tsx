import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let perms = { write: true, ai: true }
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => perms.write, useCanUseAi: () => perms.ai }))
vi.mock('@/components/admin/ai/PresetChipRow', () => ({ default: ({ onPick }: any) => <button onClick={() => onPick('A preset scene')}>preset</button> }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: ({ children }: any) => <div>{children}</div> }))
vi.mock('@/components/admin/GalleryPicker', () => ({
  default: ({ onConfirm, onClose }: any) => (
    <div data-testid="gallery">
      <button onClick={() => onConfirm([{ image_url: 'https://cdn/g.png' }])}>pick-image</button>
      <button onClick={onClose}>close-gallery</button>
    </div>
  ),
}))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, ...rest }: any) => (
    <select aria-label={rest.ariaLabel} value={value} onChange={e => onChange(isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value))}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import AiVideoButton from '@/components/admin/ai/AiVideoButton'

const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const later = globalThis.setTimeout

describe('AiVideoButton', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  // The waits between two looks at a job, which the tests end by hand; every other timer is the real one.
  let waits: (() => void)[]
  // What the next looks answer, in turn; the last one repeats.
  let looks: unknown[]
  beforeEach(() => {
    showToast.mockClear()
    perms = { write: true, ai: true }
    waits = []
    looks = [done('v')]
    fetchMock = vi.fn<(...a: any[]) => any>(async (url: string, init?: any) => {
      if (url.startsWith('/api/admin/ai/price')) return json(200, { priceInr: 2 })
      if (init?.method === 'POST') return json(200, { jobId: `j${paid()}`, usageId: 'u1', estimatedPriceInr: 8 })
      const look = looks.length > 1 ? looks.shift() : looks[0]
      return look ? json(200, look) : json(502, {})
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('setTimeout', (fn: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => (ms === 6000 ? waits.push(fn) : later(fn, ms, ...rest)))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const done = (name: string) => ({ status: 'done', videoUrl: `https://cdn/${name}.mp4`, galleryVideoId: `g-${name}`, durationSec: 4, priceInr: 8, posterUrl: `https://cdn/${name}.png` })
  const picked = (name: string) => ({ url: `https://cdn/${name}.mp4`, galleryVideoId: `g-${name}`, durationSec: 4, posterUrl: `https://cdn/${name}.png` })
  const paid = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').length
  const button = (name: string | RegExp) => screen.getByRole('button', { name })
  const look = async () => {
    await waitFor(() => expect(waits).toHaveLength(1))
    await act(async () => waits.shift()!())
  }
  /** Opens the pop-up and starts a video; `look` then asks for it. */
  const start = (onPick = vi.fn()) => {
    render(<AiVideoButton defaultPrompt="Drill spinning" defaultImageUrl="https://cdn/ref.png" usageRef="slide-1" onPick={onPick} />)
    fireEvent.click(button(/AI video/))
    fireEvent.click(button('Generate'))
    return onPick
  }

  it('renders nothing without write permission or the AI plan', () => {
    perms.write = false
    const { container, rerender } = render(<AiVideoButton onPick={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    perms = { write: true, ai: false }
    rerender(<AiVideoButton onPick={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens the dialog with the price estimate and the default prompt', async () => {
    render(<AiVideoButton feature="homepage_video" defaultPrompt="Spinning drill" label="Generate video" onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Generate video/ }))
    expect(screen.getByDisplayValue('Spinning drill')).toBeInTheDocument()
    expect(await screen.findByTestId('ai-price')).toHaveTextContent('About ₹8.00 for 4s')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/ai/price?feature=homepage_video')
  })

  it('asks for a prompt before generating', async () => {
    render(<AiVideoButton onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /AI video/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText('Describe the scene (a sentence works).')).toBeInTheDocument()
  })

  it('starts a job and polls it to completion; then the big button hands the video over and never generates', async () => {
    const onPick = start()
    const main = button('Generating…')
    expect(await screen.findByText(/Queued/)).toHaveTextContent('About ₹8.00.')
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toMatchObject({ feature: 'social_video', prompt: 'Drill spinning', imageUrl: 'https://cdn/ref.png', aspect: '9:16', durationSec: 4, ref: 'slide-1' })
    looks = [{ status: 'running' }, done('v')]
    await look()
    expect(screen.getByText(/Rendering/)).toBeInTheDocument()
    await look()
    // The very button that was pressed to generate.
    expect(main).toHaveTextContent('Use this video')
    expect(button('Generate again for ₹8.00')).toBeEnabled()
    expect(screen.getByTestId('ai-charge')).toHaveTextContent('Charged ₹8.00')
    expect(screen.getByLabelText('Drill spinning')).toHaveAttribute('controls')
    fireEvent.click(main)
    expect(onPick.mock.calls).toEqual([[picked('v')]])
    expect(showToast.mock.calls).toEqual([['Video added', 'success']])
    expect(paid()).toBe(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('makes another one from the quiet button and keeps the first', async () => {
    looks = [done('a'), done('b')]
    const onPick = start()
    await look()
    fireEvent.click(button('Generate again for ₹8.00'))
    expect(button('Use this video')).toBeDisabled()
    expect(button('Generating…')).toBeDisabled()
    await look()
    expect(paid()).toBe(2)
    expect(screen.getByRole('radio', { name: 'Video 1 of 2' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Video 2 of 2' }))
    fireEvent.click(button('Use this video'))
    expect(onPick.mock.calls).toEqual([[picked('a')]])
  })

  it('goes on when the pop-up is closed, and has the video when it opens again', async () => {
    const onPick = start()
    await waitFor(() => expect(waits).toHaveLength(1))
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
    await look()
    expect(showToast).toHaveBeenCalledWith('Your video is ready. It is in the gallery too.', 'success')
    fireEvent.click(button(/AI video/))
    fireEvent.click(button('Use this video'))
    expect(onPick).toHaveBeenCalledWith(picked('v'))
    expect(paid()).toBe(1)
  })

  it('asks again for a video that stopped answering, which costs nothing', async () => {
    looks = [null]
    const onPick = start()
    for (let i = 0; i < 5; i++) await look()
    expect(screen.getByRole('alert')).toHaveTextContent('Checking again costs nothing.')
    expect(button('Generate again for ₹8.00')).toBeEnabled()
    looks = [done('v')]
    fireEvent.click(button('Check again'))
    fireEvent.click(await screen.findByRole('button', { name: 'Use this video' }))
    expect(onPick).toHaveBeenCalledWith(picked('v'))
    expect(paid()).toBe(1)
  })

  it('keeps the one it has, and a lost one within reach, when later rounds go wrong', async () => {
    looks = [done('a'), null]
    const onPick = start()
    await look()
    fireEvent.click(button('Generate again for ₹8.00'))
    for (let i = 0; i < 5; i++) await look()
    expect(screen.getByRole('alert')).toHaveTextContent('Checking again costs nothing.')
    expect(button('Use this video')).toBeEnabled()
    // A round that never started doesn't cost it either.
    fetchMock.mockResolvedValueOnce(json(402, { balanceInr: 1, neededInr: 8 }))
    fireEvent.click(button('Generate again for ₹8.00'))
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
    expect(await screen.findByText(/Wallet balance/)).toBeInTheDocument()
    looks = [done('b')]
    fireEvent.click(button('Check again'))
    expect(await screen.findByRole('radio', { name: 'Video 1 of 2' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(button('Use this video'))
    expect(onPick.mock.calls).toEqual([[picked('b')]])
    expect(paid()).toBe(3)
  })

  it('shows the wallet top-up notice on a 402', async () => {
    render(<AiVideoButton defaultPrompt="Drill spinning" onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /AI video/ }))
    fetchMock.mockResolvedValueOnce(json(402, { balanceInr: 1, neededInr: 8 }))
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText(/Wallet balance ₹1.00 is below the ₹8.00 needed/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Top up' }).getAttribute('href')).toContain('/admin/wallet')
  })

  it('shows a start error and a failed job', async () => {
    render(<AiVideoButton defaultPrompt="Drill spinning" onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /AI video/ }))
    fetchMock.mockResolvedValueOnce(json(500, { error: 'Provider down' }))
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByText('Provider down')).toBeInTheDocument()
    looks = [{ status: 'failed', error: 'The scene was refused' }]
    fireEvent.click(button('Generate'))
    await look()
    expect(screen.getByRole('alert')).toHaveTextContent('The scene was refused')
    expect(button('Generate')).toBeEnabled()
  })

  it('uploads a pasted image URL to the gallery and picks from the gallery', async () => {
    render(<AiVideoButton onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /AI video/ }))
    fireEvent.click(screen.getByRole('button', { name: 'preset' }))
    expect(screen.getByDisplayValue('A preset scene')).toBeInTheDocument()
    const upload = screen.getByRole('button', { name: 'Upload' })
    expect(upload).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText('https://...'), { target: { value: 'https://ext/x.png' } })
    fetchMock.mockResolvedValueOnce(json(200, { image_url: 'https://cdn/uploaded.png' }))
    fireEvent.click(upload)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Added to Gallery', 'success'))
    expect(screen.getByDisplayValue('https://cdn/uploaded.png')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pick from Gallery' }))
    fireEvent.click(screen.getByText('pick-image'))
    expect(screen.getByDisplayValue('https://cdn/g.png')).toBeInTheDocument()
  })
})
