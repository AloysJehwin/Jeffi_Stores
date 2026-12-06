import { NextRequest, NextResponse } from 'next/server'
import { authenticateUser } from '@/lib/auth/jwt'
import { customerProgramsAllowed } from '@/lib/loyalty/settings'
import { findLiveGame, localizePlayResult, playGame } from '@/lib/rewards/game'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Play once per period; a repeat returns the same result (idempotent), never a second coupon. */
async function post(request: NextRequest, { params }: { params: Promise<{ gameKey: string }> }) {
  const { gameKey } = await params
  if (!UUID.test(gameKey)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const user = await authenticateUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await customerProgramsAllowed())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const game = await findLiveGame(gameKey.toLowerCase())
  if (!game) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const result = await playGame(game, user.userId)
  const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
  return NextResponse.json(await localizePlayResult(result, game.gameKey ?? gameKey.toLowerCase(), locale))
}

export const POST = withApiErrors(post)
