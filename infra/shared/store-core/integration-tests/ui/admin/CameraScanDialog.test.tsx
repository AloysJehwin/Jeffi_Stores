import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import '@zxing/library' // warm: the scanner imports it lazily

const controls: { stop: ReturnType<typeof vi.fn>; switchTorch?: ReturnType<typeof vi.fn> } = { stop: vi.fn() }
let onFrame: ((result: any) => void) | undefined
let failure: Error | null = null
vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints(_c: unknown, _v: unknown, cb: (result: any) => void) {
      onFrame = cb
      return failure ? Promise.reject(failure) : Promise.resolve(controls)
    }
  },
}))

import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { parseLabelUrl, toResolvableCode } from '@/lib/admin/scan-code'

async function read(text: string) {
  await waitFor(() => expect(onFrame).toBeDefined())
  await act(async () => {
    onFrame!({ getText: () => text })
  })
}

describe('CameraScanDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    onFrame = undefined
    failure = null
    delete controls.switchTorch
  })

  it('renders nothing while closed', () => {
    render(<CameraScanDialog open={false} onClose={() => {}} onCode={async () => null} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('stays open with the message on a bad code and closes on a good one', async () => {
    const onClose = vi.fn()
    const onCode = vi.fn().mockResolvedValueOnce('No product found').mockResolvedValueOnce(null)
    render(<CameraScanDialog open onClose={onClose} onCode={onCode} />)
    await read('A1')
    expect(await screen.findByText('No product found')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await read('B2')
    expect(onCode.mock.calls.map(c => c[0])).toEqual(['A1', 'B2'])
    expect(onClose).toHaveBeenCalled()
  })

  it('releases the camera when it goes away', async () => {
    const { unmount } = render(<CameraScanDialog open onClose={() => {}} onCode={async () => null} />)
    await waitFor(() => expect(onFrame).toBeDefined())
    await act(async () => {})
    unmount()
    expect(controls.stop).toHaveBeenCalled()
  })

  it('explains a blocked camera and closes with Escape', async () => {
    failure = Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    const onClose = vi.fn()
    render(<CameraScanDialog open onClose={onClose} onCode={async () => null} />)
    expect(await screen.findByText(/Camera permission is blocked/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('offers the torch only when the camera has one', async () => {
    controls.switchTorch = vi.fn().mockResolvedValue(undefined)
    render(<CameraScanDialog open onClose={() => {}} onCode={async () => null} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn torch on' }))
    expect(controls.switchTorch).toHaveBeenCalledWith(true)
    expect(await screen.findByRole('button', { name: 'Turn torch off' })).toBeInTheDocument()
  })
})

describe('label QR codes', () => {
  it('reads the SKU out of a label URL and leaves other codes alone', async () => {
    const url = 'https://admin.shop.test/dashboard?scan_pid=p1&scan_sku=HM-1'
    expect(parseLabelUrl(url)).toEqual({ pid: 'p1', vid: '', sku: 'HM-1' })
    expect(parseLabelUrl('HM-1')).toBeNull()
    expect(await toResolvableCode(url)).toBe('HM-1')
    expect(await toResolvableCode('8901234567890')).toBe('8901234567890')
  })
})
