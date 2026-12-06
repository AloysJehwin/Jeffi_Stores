import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryMany } from '@/lib/shared/db'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { mailShell } from '@/lib/shared/mail-template'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { sendStaffMail } from '@/lib/email/recipient'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const tApi = await getTranslations('admin.core')
      return NextResponse.json({ error: tApi('api.common.unauthorized') }, { status: 401 })
    }

    const body = await request.json()
    const { scopeKey, scopeLabel, pagePath } = body

    if (!scopeKey || !pagePath) {
      const tApi = await getTranslations('admin.core')
      return NextResponse.json({ error: tApi('api.accessRequest.missingFields') }, { status: 400 })
    }

    const superAdmins = await queryMany<{ email: string; first_name: string | null }>(
      `SELECT u.email, u.first_name
       FROM admins a
       JOIN users u ON u.id = a.user_id
       WHERE a.role = 'super_admin' AND a.is_active = TRUE AND u.email IS NOT NULL`,
      []
    )

    if (superAdmins.length === 0) {
      return NextResponse.json({ ok: true })
    }

    const requesterName = admin.first_name && admin.last_name ? `${admin.first_name} ${admin.last_name}` : admin.email
    const toEmails = superAdmins.map(r => r.email).join(', ')
    const brand = await currentBrandNameAsync()

    await sendStaffMail(toEmails, 'email.staff', (to, { t, frame, locale }) =>
      sendAuditedMail({
        kind: 'access_request',
        from: `"Jeffi Admin" <${process.env.SES_ADMIN_FROM_EMAIL || process.env.SES_FROM_EMAIL}>`,
        to,
        subject: t('accessRequest.subject', { name: requesterName, scope: scopeLabel || scopeKey }),
        html: mailShell({
          brand,
          ...frame,
          kicker: t('accessRequest.kicker'),
          title: t('accessRequest.title'),
          content: `
          <div class="card">
            <div class="label">${t('accessRequest.requestedBy')}</div>
            <div class="value">${requesterName} <span style="font-weight:400;color:#888;">(${admin.email})</span></div>
            <div class="label">${t('accessRequest.requiresScope')}</div>
            <div class="value"><span class="badge">${scopeLabel || scopeKey}</span></div>
            <div class="label">${t('accessRequest.attemptedPage')}</div>
            <div class="value mono" style="font-size:13px;">${pagePath}</div>
            <p style="margin-top:16px;font-size:14px;">${t.markup('accessRequest.howToGrant', { strong: chunks => `<strong>${chunks}</strong>` })}</p>
          </div>
        `,
          footerLines: [t('accessRequest.automated')],
          extraCss: `
          .label { font-size: 12px; color: #888; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px; }
          .value { font-size: 15px; font-weight: 600; margin-bottom: 16px; }
          .badge { display: inline-block; background: #fef3c7; color: #92400e; padding: 2px 10px; border-radius: 9999px; font-size: 13px; font-weight: 600; }
        `,
        }),
        locale,
      })
    )

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    const tApi = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || tApi('api.common.serverError') }, { status: 500 })
  }
}
