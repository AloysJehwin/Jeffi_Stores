import { NextRequest } from 'next/server'
import { proxyAdminMessaging } from '@/lib/messaging/proxy'

// The WhatsApp template library: GET browses it, POST adds picks to this store's templates and its Meta queue, DELETE
// takes queued ones out. proxyAdminMessaging checks the scope before forwarding.
export const GET = (req: NextRequest) => proxyAdminMessaging(req, '/wa/library', 'templates:read')
export const POST = (req: NextRequest) => proxyAdminMessaging(req, '/wa/library', 'templates:write')
export const DELETE = (req: NextRequest) => proxyAdminMessaging(req, '/wa/library', 'templates:write')
