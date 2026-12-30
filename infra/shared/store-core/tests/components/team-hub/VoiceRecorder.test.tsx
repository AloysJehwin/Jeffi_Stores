import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, stubFetch } from './_setup'
import { stubXhr, attachment } from './_xhr'
import Composer from '@/components/team-hub/Composer'
import VoiceRecorder, { canRecordVoice } from '@/components/team-hub/VoiceRecorder'

const stopTrack = vi.fn()
let recorders: FakeRecorder[] = []
class FakeRecorder {
  state = 'inactive'
  mimeType = 'audio/webm;codecs=opus'
  ondataavailable: ((e: any) => void) | null = null
  onstop: (() => void) | null = null
  constructor() {
    recorders.push(this)
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['voice'], { type: 'audio/webm' }) })
    this.onstop?.()
  }
}

beforeEach(() => {
  ;(globalThis as any).__toast = toastStub
  vi.clearAllMocks()
  recorders = []
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('VoiceRecorder', () => {
  it('is offered only when the browser can record', () => {
    expect(canRecordVoice()).toBe(true)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
    expect(canRecordVoice()).toBe(false)
  })

  it('records, shows the timer, sends a file named for the recorder type and frees the mic', async () => {
    const onSend = vi.fn()
    render(<VoiceRecorder onSend={onSend} onCancel={() => {}} />)
    await waitFor(() => expect(screen.getByText('Recording')).toBeTruthy())
    expect(screen.getByRole('timer').textContent).toBe('0:00')
    fireEvent.click(screen.getByRole('button', { name: 'Send voice note' }))
    await waitFor(() => expect(onSend).toHaveBeenCalled())
    const [file, secs] = onSend.mock.calls[0]
    expect(file.name).toMatch(/^voice-note-\d+\.webm$/)
    expect(file.type).toBe('audio/webm')
    expect(secs).toBeGreaterThanOrEqual(1)
    expect(stopTrack).toHaveBeenCalled()
  })

  it('discards on cancel and releases the mic', async () => {
    const onSend = vi.fn()
    const onCancel = vi.fn()
    render(<VoiceRecorder onSend={onSend} onCancel={onCancel} />)
    await waitFor(() => expect(screen.getByText('Recording')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Discard recording' }))
    expect(onCancel).toHaveBeenCalled()
    expect(onSend).not.toHaveBeenCalled()
    expect(stopTrack).toHaveBeenCalled()
  })

  it('says so and closes when the microphone is blocked', async () => {
    ;(navigator.mediaDevices.getUserMedia as any).mockRejectedValueOnce(new Error('denied'))
    const onCancel = vi.fn()
    render(<VoiceRecorder onSend={() => {}} onCancel={onCancel} />)
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith(expect.stringContaining('Microphone')))
    expect(onCancel).toHaveBeenCalled()
  })

  it('in the composer: uploads the note and posts it at once as a voice note with its length', async () => {
    const xhrs = stubXhr()
    const calls = stubFetch([['POST /api/t/channels/c1/messages', { message: { id: 'v1' } }]])
    const onPosted = vi.fn()
    render(<Composer apiBase="/api/t" channelId="c1" members={[]} onPosted={onPosted} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Record a voice note' }))
    await waitFor(() => expect(screen.getByText('Recording')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Send voice note' }))
    await waitFor(() => expect(xhrs).toHaveLength(1))
    expect(xhrs[0].sent.get('file').name).toMatch(/^voice-note-/)
    act(() => xhrs[0].respond(201, { attachment: attachment({ key: 'team-hub/a1/v.webm', name: 'voice.webm', type: 'audio/webm', kind: 'voice' }) }))
    await waitFor(() => expect(onPosted).toHaveBeenCalledWith({ id: 'v1' }))
    const body = calls.at(-1)!.body
    expect(body.body).toBe('')
    expect(body.attachments).toHaveLength(1)
    expect(body.attachments[0]).toMatchObject({ key: 'team-hub/a1/v.webm', voice: true })
    expect(body.attachments[0].duration).toBeGreaterThanOrEqual(1)
  })
})
