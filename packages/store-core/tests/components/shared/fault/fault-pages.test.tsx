import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import enCommon from '../../../../../i18n/messages/en/common.json'

// The page every error.tsx shows (FaultPage on FaultScreen), the whole-document one of global-error.tsx (GlobalFault),
// and the watcher in each root layout (FaultWatch): words, reference, Try again and Back; a page older than the release
// reloads itself instead where release-skew allows it (reloadFor), else says it was updated; faults no page catches go
// to our log.

const { reportFault, reloadFor, refresh } = vi.hoisted(() => ({ reportFault: vi.fn(), reloadFor: vi.fn(), refresh: vi.fn() }))
vi.mock('@/lib/client/fault-report', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/client/fault-report')>()), reportFault }))
vi.mock('@/lib/client/release-skew', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/client/release-skew')>()), reloadFor }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
// 'none': no file of words loads (no network); 'hang': it never answers.
const words = vi.hoisted(() => ({ mode: 'real' as 'real' | 'none' | 'hang' }))
vi.mock('@/lib/client/fault-texts', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/client/fault-texts')>()
  const loadFaultTexts = (l: string) => (words.mode === 'none' ? Promise.resolve(null) : words.mode === 'hang' ? new Promise<null>(() => {}) : real.loadFaultTexts(l))
  return { ...real, loadFaultTexts }
})

import FaultScreen, { homeFor } from '@/components/shared/fault/FaultScreen'
import FaultPage from '@/components/shared/fault/FaultPage'
import GlobalFault from '@/components/shared/fault/GlobalFault'
import FaultWatch, { ignoredFault } from '@/components/shared/fault/FaultWatch'
import { keptFaultTexts } from '@/lib/client/fault-texts'
import { RELOAD_KEPT } from '@/lib/client/release-skew'

const fault = enCommon.fault
const serverFault = () => Object.assign(new Error('An error occurred in the Server Components render.'), { digest: '2754391877' })
const chunkGone = () => Object.assign(new Error('Loading chunk 812 failed.'), { name: 'ChunkLoadError' })

beforeEach(() => {
  words.mode = 'real'
  reportFault.mockReset()
  reloadFor.mockReset().mockResolvedValue(true)
  refresh.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('FaultScreen', () => {
  const texts = { title: 'T', body: 'B', retry: 'Retry', back: 'Back', reference: 'Ref', copy: 'Copy the reference', copied: 'Copied' }

  it('says what happened and offers Try again and Back', () => {
    const onRetry = vi.fn()
    const onBack = vi.fn()
    render(<FaultScreen texts={texts} reference="C-ABC123" onRetry={onRetry} onBack={onBack} />)
    expect(screen.getByRole('alert').textContent).toContain('T')
    fireEvent.click(screen.getByText('Retry'))
    fireEvent.click(screen.getByText('Back'))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(screen.getByText('C-ABC123')).toBeTruthy()
  })

  it('copies the reference', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<FaultScreen texts={texts} reference="C-ABC123" onRetry={() => {}} />)
    fireEvent.click(screen.getByLabelText('Copy the reference'))
    expect(writeText).toHaveBeenCalledWith('C-ABC123')
    expect(await screen.findByLabelText('Copied')).toBeTruthy()
  })

  it('on a phone gives the two buttons the width, Try again last, and leaves the arrow to the page direction', () => {
    render(<FaultScreen texts={texts} reference="C-ABC123" onRetry={() => {}} onBack={() => {}} />)
    const retry = screen.getByText('Retry').closest('button')!
    expect(retry.parentElement!.className).toContain('button-row')
    expect(retry.className).toContain('max-md:order-last')
    // globals.css turns lucide's arrow for right-to-left; a turn of its own would point Back forward again.
    expect(screen.getByText('Back').closest('button')!.querySelector('svg')!.getAttribute('class')).not.toMatch(/rtl:/)
  })

  it('goes back to the start of the app the page belongs to when there is no page before', () => {
    expect(homeFor('/admin/orders/42')).toBe('/admin')
    expect(homeFor('/ecom/dashboard')).toBe('/ecom')
    expect(homeFor('/administrator')).toBe('/')
    expect(homeFor('/products/bolt')).toBe('/')
  })
})

describe('FaultPage', () => {
  it("shows the fault in the person's words with the server's reference, and logs it once", () => {
    render(<FaultPage error={serverFault()} reset={() => {}} />)
    expect(screen.getByText(fault.title)).toBeTruthy()
    expect(screen.getByText(fault.body)).toBeTruthy()
    expect(screen.getByText('2754391877')).toBeTruthy()
    expect(reportFault).toHaveBeenCalledTimes(1)
    expect(reportFault.mock.calls[0][1]).toBe('boundary')
  })

  it('Try again draws the server part anew', () => {
    const reset = vi.fn()
    render(<FaultPage error={serverFault()} reset={reset} />)
    fireEvent.click(screen.getByText(fault.retry))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('reloads quietly when the page is older than the release', async () => {
    const { container } = render(<FaultPage error={chunkGone()} reset={() => {}} />)
    await act(async () => {})
    expect(reloadFor).toHaveBeenCalledTimes(1)
    expect(reloadFor.mock.calls[0][0]).toMatchObject({ name: 'ChunkLoadError' })
    expect(reportFault.mock.calls[0][1]).toBe('release')
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.queryByText(fault.title)).toBeNull()
  })

  it('says the page was updated, with Reload, when it stays (in use, no newer release, or a repeat)', async () => {
    reloadFor.mockResolvedValue(false)
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/admin', reload })
    render(<FaultPage error={chunkGone()} reset={() => {}} />)
    // Blank while it is decided: the words never flash before a reload.
    expect(screen.queryByText(fault.updatedTitle)).toBeNull()
    expect(await screen.findByText(fault.updatedTitle)).toBeTruthy()
    fireEvent.click(screen.getByText(fault.reload))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('says so too when the person stops the reload (a leave-page prompt)', async () => {
    render(<FaultPage error={chunkGone()} reset={() => {}} />)
    await act(async () => {})
    expect(screen.queryByText(fault.updatedTitle)).toBeNull()
    act(() => {
      window.dispatchEvent(new Event(RELOAD_KEPT))
    })
    expect(screen.getByText(fault.updatedTitle)).toBeTruthy()
  })
})

describe('GlobalFault', () => {
  it('draws the reference at once and the words in a moment, and logs the fault', async () => {
    render(<GlobalFault error={serverFault()} reset={() => {}} />)
    expect(screen.getByText('2754391877')).toBeTruthy()
    expect(await screen.findByText(fault.title)).toBeTruthy()
    expect(screen.getByText(fault.retry)).toBeTruthy()
    expect(reportFault.mock.calls[0][1]).toBe('global')
  })

  it('shows the words in English when none can be loaded', async () => {
    words.mode = 'none'
    render(<GlobalFault error={serverFault()} reset={() => {}} />)
    expect(await screen.findByText(fault.title)).toBeTruthy()
    expect(screen.getByRole('button', { name: fault.retry })).toBeTruthy()
    expect(screen.getByRole('button', { name: fault.back })).toBeTruthy()
  })

  it('shows English after three seconds while the words are still on their way', async () => {
    words.mode = 'hang'
    vi.useFakeTimers()
    try {
      render(<GlobalFault error={serverFault()} reset={() => {}} />)
      expect(screen.queryByText(fault.title)).toBeNull()
      await act(async () => {
        vi.advanceTimersByTime(3000)
      })
      expect(screen.getByText(fault.title)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reloads instead when the page is older than the release', async () => {
    const { container } = render(<GlobalFault error={chunkGone()} reset={() => {}} />)
    await act(async () => {})
    expect(reloadFor).toHaveBeenCalledTimes(1)
    expect(reportFault.mock.calls[0][1]).toBe('release')
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.queryByText(fault.updatedTitle)).toBeNull()
  })

  it('says the page was updated, with Reload, when it stays', async () => {
    reloadFor.mockResolvedValue(false)
    render(<GlobalFault error={chunkGone()} reset={() => {}} />)
    expect(await screen.findByText(fault.updatedTitle)).toBeTruthy()
    expect(screen.getByRole('button', { name: fault.reload })).toBeTruthy()
  })
})

describe('FaultWatch', () => {
  const raise = (error: unknown, filename = `${window.location.origin}/_next/static/chunks/app.js`) =>
    act(() => {
      window.dispatchEvent(new ErrorEvent('error', { error, message: String((error as Error)?.message ?? error), filename }))
    })

  it('keeps the texts for global-error and logs what no error page catches', () => {
    const { unmount } = render(<FaultWatch />)
    expect(keptFaultTexts()?.texts).toMatchObject({ title: fault.title })
    raise(new TypeError('x is undefined'))
    expect(reportFault).toHaveBeenCalledTimes(1)
    expect(reportFault.mock.calls[0][1]).toBe('window')
    act(() => {
      window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('lost promise') }))
    })
    expect(reportFault.mock.calls[1][1]).toBe('rejection')
    unmount()
    raise(new TypeError('after unmount'))
    expect(reportFault).toHaveBeenCalledTimes(2)
  })

  it('logs a script file of an older release and leaves the reload to release-skew', () => {
    reloadFor.mockResolvedValue(false)
    render(<FaultWatch />)
    raise(chunkGone())
    expect(reloadFor).toHaveBeenCalledTimes(1)
    expect(reportFault).toHaveBeenCalledTimes(1)
    expect(reportFault.mock.calls[0][1]).toBe('release')
  })

  it("leaves out other sites' scripts and the browser's own notes", () => {
    expect(ignoredFault(new Error('x'), 'https://www.googletagmanager.com/gtag/js')).toBe(true)
    expect(ignoredFault('Script error.')).toBe(true)
    expect(ignoredFault(new Error('ResizeObserver loop completed with undelivered notifications.'))).toBe(true)
    expect(ignoredFault(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(true)
    expect(ignoredFault(Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;push;/admin/coupons;307;' }))).toBe(true)
    expect(ignoredFault(Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' }))).toBe(true)
    expect(ignoredFault(new TypeError('x is undefined'), `${window.location.origin}/_next/static/chunks/app.js`)).toBe(false)
  })
})
