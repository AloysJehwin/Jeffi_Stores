// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ handleChatPath: vi.fn(), chatPreflight: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/items/chat-trigger', () => ({
  handleChatPath: (...a: unknown[]) => h.handleChatPath(...a),
  chatPreflight: (...a: unknown[]) => h.chatPreflight(...a),
}))

import { GET, OPTIONS, POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/chat/[...path]/route'

const ctx = { params: Promise.resolve({ path: ['wf', 'node'] }) }

beforeEach(() => {
  vi.clearAllMocks()
  h.handleChatPath.mockResolvedValue(new NextResponse('ok', { status: 200 }))
  h.chatPreflight.mockReturnValue(new NextResponse(null, { status: 204 }))
})

describe('/api/webhooks/outreach-workflows/chat/[...path]', () => {
  it('hands GET and POST to the chat handler with the path', async () => {
    expect((await GET(new NextRequest('http://localhost/x'), ctx)).status).toBe(200)
    expect(h.handleChatPath).toHaveBeenLastCalledWith(expect.any(NextRequest), ['wf', 'node'])
    await POST(new NextRequest('http://localhost/x', { method: 'POST', body: '{}' }), ctx)
    expect(h.handleChatPath).toHaveBeenCalledTimes(2)
  })
  it('answers the CORS preflight', async () => {
    expect(OPTIONS(new NextRequest('http://localhost/x', { method: 'OPTIONS' })).status).toBe(204)
  })
})
