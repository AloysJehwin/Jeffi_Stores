import { NextRequest, NextResponse } from 'next/server'

export const ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
export const ID2 = 'b1ffcd88-8d1a-4fe9-9c7e-7cc0ce491b22'
export const admin = { adminId: 'admin-1', username: 'a', role: 'super_admin', scopes: [] as string[] }
export const params = (id = ID) => ({ params: Promise.resolve({ id }) })

export function req(method: string, body?: unknown, qs = '') {
  return new NextRequest(`http://localhost/api/admin/warehouses${qs}`, {
    method,
    headers: { 'content-type': 'application/json', cookie: 'admin_sid=t' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export const denied = {
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
  forbidden: () => NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }),
}
