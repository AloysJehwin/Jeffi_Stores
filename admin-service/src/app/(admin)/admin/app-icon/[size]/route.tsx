import { adminIconResponse } from '@/lib/admin/pwa'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  return adminIconResponse((await params).size)
}
