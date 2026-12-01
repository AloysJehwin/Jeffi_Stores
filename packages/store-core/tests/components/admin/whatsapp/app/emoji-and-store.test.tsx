import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, renderHook, act } from '@testing-library/react'
import EmojiPicker, { QUICK_EMOJIS } from '@/components/admin/whatsapp/app/thread/EmojiPicker'
import { closeQuoteDraft, getQuoteDraft, openQuoteDraft, setQuoteDraft, subscribeQuoteDraft, useQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'

afterEach(() => {
  cleanup()
  setQuoteDraft(null)
})

describe('EmojiPicker', () => {
  it('picks an emoji and switches category', () => {
    const onPick = vi.fn()
    render(<EmojiPicker onPick={onPick} />)
    fireEvent.click(screen.getByLabelText('😀'))
    expect(onPick).toHaveBeenCalledWith('😀')
    expect(screen.queryByLabelText('📦')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Objects' }))
    fireEvent.click(screen.getByLabelText('📦'))
    expect(onPick).toHaveBeenLastCalledWith('📦')
    expect(QUICK_EMOJIS).toHaveLength(6)
  })
})

describe('quote-draft-store', () => {
  it('opens, notifies subscribers, dedupes ids and closes', () => {
    const fn = vi.fn()
    const off = subscribeQuoteDraft(fn)
    openQuoteDraft('s1', ['m1', 'm2', 'm1'])
    expect(getQuoteDraft()).toEqual({ chatId: 's1', messageIds: ['m1', 'm2'] })
    expect(fn).toHaveBeenCalledTimes(1)
    closeQuoteDraft()
    expect(getQuoteDraft()).toBeNull()
    openQuoteDraft('s1', [])
    expect(getQuoteDraft()).toBeNull()
    off()
    openQuoteDraft('s1', ['m1'])
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('useQuoteDraft follows the store', () => {
    const { result } = renderHook(() => useQuoteDraft())
    expect(result.current).toBeNull()
    act(() => openQuoteDraft('s2', ['m9']))
    expect(result.current).toEqual({ chatId: 's2', messageIds: ['m9'] })
  })
})
