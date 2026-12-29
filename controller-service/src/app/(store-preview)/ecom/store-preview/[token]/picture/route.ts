import { previewPicture } from '@controller/lib/store-preview/picture'
import { previewByToken } from '@controller/lib/store-preview/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The shop front of a preview as a 1200x630 picture, for the link's card and for mails. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const p = await previewByToken((await params).token)
  return (p && (await previewPicture(p))) ?? new Response('Not found', { status: 404 })
}
