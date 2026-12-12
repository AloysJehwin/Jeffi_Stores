import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { loginReportBody, unexpectedDbLogins } from '@controller/lib/infrastructure/db-logins'
import { sendPlatformAlert } from '@controller/lib/provisioning/alerts'

export const dynamic = 'force-dynamic'

const WINDOW_SEC = 6 * 60

/** Mails the platform admin when the flagship database has a login it shouldn't (lib/infrastructure/db-logins.ts). */
export async function GET(req: NextRequest) {
  if (!verifyCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const report = await unexpectedDbLogins(WINDOW_SEC)
  const found = report.sessions.length + report.roles.length
  if (found) {
    const who = [...new Set(report.sessions.map(s => s.usename))].join(', ') || report.roles.join(', ')
    await sendPlatformAlert(`Unexpected login to the platform database: ${who}`, loginReportBody(report), { kind: 'db_access_alert', chrome: 'dbAccess' })
  }
  return NextResponse.json({ sessions: report.sessions.length, roles: report.roles.length, alerted: found > 0 })
}
