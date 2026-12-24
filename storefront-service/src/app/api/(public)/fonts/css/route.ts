import { fontCssResponse } from '@/lib/site/self-hosted-fonts'

export const dynamic = 'force-dynamic'

// A store in Europe: its theme's Google Fonts stylesheet from its own host (lib/site/self-hosted-fonts.ts).
export async function GET(request: Request) {
  return fontCssResponse(new URL(request.url))
}
