import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import VoiceRecorder, { pickVoiceMime, clock, voiceSupported } from '@/components/chat/VoiceRecorder'

class FakeRecorder {
  static isTypeSupported = (m: string): boolean => m === 'audio/mp4'
  state = 'inactive'
  ondataavailable: ((e: any) => void) | null = null
  onstop: (() => void) | null = null
  constructor(public stream: unknown, public opts: unknown) {}
  start() { this.state = 'recording' }
  stop() { this.state = 'inactive'; this.onstop?.() }
}

const track = { stop: vi.fn() }
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('helpers', () => {
  it('picks the first supported mime and formats the clock', () => {
    expect(pickVoiceMime(m => m === 'audio/mp4')).toBe('audio/mp4')
    expect(pickVoiceMime(() => false)).toBeNull()
    expect(clock(65)).toBe('1:05')
  })

  it('prefers ogg/opus, then webm/opus, then mp4', () => {
    expect(pickVoiceMime(() => true)).toBe('audio/ogg;codecs=opus')
    expect(pickVoiceMime(m => m !== 'audio/ogg;codecs=opus')).toBe('audio/webm;codecs=opus')
    expect(pickVoiceMime(m => m === 'audio/mp4')).toBe('audio/mp4')
  })

  it('reports unsupported without MediaRecorder', () => {
    vi.stubGlobal('MediaRecorder', undefined)
    expect(voiceSupported()).toBe(false)
  })
})

describe('VoiceRecorder', () => {
  it('cancels with a reason when the browser cannot record', async () => {
    vi.stubGlobal('MediaRecorder', undefined)
    const onCancel = vi.fn()
    render(<VoiceRecorder onDone={vi.fn()} onCancel={onCancel} />)
    await flush()
    expect(onCancel).toHaveBeenCalledWith('Voice notes are not supported in this browser')
  })

  it('cancels with a microphone hint when access is denied', async () => {
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error('denied')) } })
    const onCancel = vi.fn()
    render(<VoiceRecorder onDone={vi.fn()} onCancel={onCancel} />)
    await flush()
    expect(onCancel).toHaveBeenCalledWith('Allow microphone access to record a voice note')
  })

  it('shows the record controls, ticks the timer and cancels', async () => {
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }) } })
    const onCancel = vi.fn()
    render(<VoiceRecorder onDone={vi.fn()} onCancel={onCancel} />)
    await flush()
    expect(screen.getByRole('status', { name: 'Recording voice note' })).toBeTruthy()
    expect(screen.getByText('0:00')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(3000) })
    expect(screen.getByText('0:03')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Cancel recording'))
    expect(onCancel).toHaveBeenCalledWith()
    expect(track.stop).toHaveBeenCalled()
  })

  it('hands back a File when stopped with recorded audio', async () => {
    let rec: FakeRecorder | undefined
    class Capturing extends FakeRecorder { constructor(s: unknown, o: unknown) { super(s, o); rec = this } }
    vi.stubGlobal('MediaRecorder', Capturing)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }) } })
    const onDone = vi.fn()
    render(<VoiceRecorder onDone={onDone} onCancel={vi.fn()} />)
    await flush()
    rec!.ondataavailable?.({ data: new Blob(['abc'], { type: 'audio/mp4' }) })
    fireEvent.click(screen.getByLabelText('Stop and attach'))
    expect(onDone).toHaveBeenCalledTimes(1)
    const file = onDone.mock.calls[0][0] as File
    expect(file.type).toBe('audio/mp4')
    expect(file.name).toMatch(/^voice-note-\d+\.m4a$/)
  })

  it('asks for mono, echo-cancelled, noise-suppressed audio and labels a webm upload accurately', async () => {
    let rec: FakeRecorder | undefined
    class Webm extends FakeRecorder {
      static isTypeSupported = (m: string) => m === 'audio/webm;codecs=opus'
      constructor(s: unknown, o: unknown) { super(s, o); rec = this }
    }
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] })
    vi.stubGlobal('MediaRecorder', Webm)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    const onDone = vi.fn()
    render(<VoiceRecorder onDone={onDone} onCancel={vi.fn()} />)
    await flush()
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    expect(rec!.opts).toEqual({ mimeType: 'audio/webm;codecs=opus' })
    rec!.ondataavailable?.({ data: new Blob(['abc']) })
    fireEvent.click(screen.getByLabelText('Stop and attach'))
    const file = onDone.mock.calls[0][0] as File
    expect(file.type).toBe('audio/webm')
    expect(file.name).toMatch(/^voice-note-\d+\.webm$/)
  })
})
