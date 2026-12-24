import { fontFileResponse } from '@/lib/site/self-hosted-fonts'

export const dynamic = 'force-dynamic'

// The font files that stylesheet names, fetched from Google's font host by the server (lib/site/self-hosted-fonts.ts).
export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return fontFileResponse((await ctx.params).path)
}
