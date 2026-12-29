import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'

let onFrame: (f: any) => void = () => {}
vi.mock('@/lib/client/admin-events-client', () => ({
  subscribeAdminEvents: (fn: (f: any) => void) => {
    onFrame = fn
    return () => {}
  },
}))

import NotificationBell from '@/components/admin/NotificationBell'

const row = (id: string, type: string) => ({ id, type, category: 'c', title: `T-${id}`, message: null, link: null, severity: 'info', is_read: false, created_at: '2026-01-01T00:00:00Z' })
const natives = vi.fn()

beforeEach(() => {
  class N {
    static permission = 'granted'
    static requestPermission = vi.fn().mockResolvedValue('granted')
    constructor(title: string) {
      natives(title)
    }
  }
  vi.stubGlobal('Notification', N)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  natives.mockReset()
  window.history.replaceState(null, '', '/')
})

const push = (items: any[]) => act(() => onFrame({ kind: 'notifications', items, unreadCount: items.length }))

describe('NotificationBell native toasts', () => {
  it('toasts a whatsapp_message row off the WhatsApp page', () => {
    render(<NotificationBell />)
    push([])
    push([row('1', 'whatsapp_message')])
    expect(natives).toHaveBeenCalledWith('T-1')
  })

  it('skips whatsapp_message toasts on the WhatsApp page but not other types', () => {
    window.history.replaceState(null, '', '/admin/whatsapp?c=s-1')
    render(<NotificationBell />)
    push([])
    push([row('1', 'whatsapp_message'), row('2', 'order_new')])
    expect(natives).toHaveBeenCalledTimes(1)
    expect(natives).toHaveBeenCalledWith('T-2')
  })
})
