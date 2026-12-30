import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'

import AdminSwRegister from '@/components/admin/pwa/AdminSwRegister'
import InstallAppMenuItem from '@/components/admin/pwa/InstallAppMenuItem'
import OfflineRetryButton from '@/components/admin/pwa/OfflineRetryButton'

function media(standalone: boolean) {
  window.matchMedia = vi.fn((q: string) => ({ matches: standalone && q.includes('standalone'), addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
}

function installPrompt() {
  const prompt = vi.fn(async () => {})
  const ev = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
  return { ev, prompt }
}

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('AdminSwRegister', () => {
  function stubWorker() {
    const register = vi.fn(async () => ({}))
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true })
    return register
  }

  it('registers /sw.js at the admin root once the page has loaded', () => {
    vi.stubEnv('NEXT_PUBLIC_ADMIN_SW', '1')
    const register = stubWorker()
    render(<AdminSwRegister />)
    window.dispatchEvent(new Event('load'))
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
  })

  it('stays out of development builds and of iframes', () => {
    const register = stubWorker()
    render(<AdminSwRegister />)
    window.dispatchEvent(new Event('load'))
    expect(register).not.toHaveBeenCalled()

    cleanup()
    vi.stubEnv('NEXT_PUBLIC_ADMIN_SW', '1')
    const top = Object.getOwnPropertyDescriptor(window, 'top')
    Object.defineProperty(window, 'top', { value: {}, configurable: true })
    render(<AdminSwRegister />)
    window.dispatchEvent(new Event('load'))
    expect(register).not.toHaveBeenCalled()
    if (top) Object.defineProperty(window, 'top', top)
    else delete (window as unknown as { top?: unknown }).top
  })
})

describe('InstallAppMenuItem', () => {
  it('offers the browser prompt and calls it on click', async () => {
    media(false)
    render(<InstallAppMenuItem />)
    expect(screen.queryByText('Install app')).toBeNull()
    const { ev, prompt } = installPrompt()
    act(() => {
      window.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(true)
    fireEvent.click(screen.getByText('Install app'))
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('is hidden once the app is already installed and running', () => {
    media(true)
    render(<InstallAppMenuItem />)
    const { ev } = installPrompt()
    act(() => {
      window.dispatchEvent(ev)
    })
    expect(screen.queryByText('Install app')).toBeNull()
  })

  it('shows the two steps on iOS Safari, which has no prompt', () => {
    media(false)
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')
    render(<InstallAppMenuItem />)
    fireEvent.click(screen.getByText('Add to Home Screen'))
    expect(screen.getByText(/Tap the Share button in Safari/)).toBeTruthy()
    expect(screen.getByText(/Then choose/)).toBeTruthy()
  })

  it('shows nothing in a browser that cannot install', () => {
    media(false)
    const { container } = render(<InstallAppMenuItem />)
    expect(container.textContent).toBe('')
  })
})

describe('OfflineRetryButton', () => {
  it('reloads the page', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    render(<OfflineRetryButton label="Retry" />)
    fireEvent.click(screen.getByText('Retry'))
    expect(reload).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
