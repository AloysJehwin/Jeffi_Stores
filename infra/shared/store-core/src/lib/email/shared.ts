import 'server-only'
import nodemailer from 'nodemailer'
import { queryMany } from '@/lib/shared/db'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import {
  customerMailFromAsync,
  adminMailFrom,
  currentBrandName,
  currentBrandNameAsync,
  currentAdminBaseUrl,
  currentAdminBaseUrlAsync,
  platformAdminEmail,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
} from '@/lib/catalog/brand'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { mailShell } from '@/lib/shared/mail-template'

export { sendAuditedMail, mailShell, createAdminNotification }
export {
  customerMailFromAsync,
  adminMailFrom,
  currentBrandName,
  currentBrandNameAsync,
  currentAdminBaseUrl,
  currentAdminBaseUrlAsync,
  platformAdminEmail,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
}

/**
 * Store name for email bodies. Synchronous on purpose: templates are built inside string
 * literals, and currentBrandName reads the tenant from AsyncLocalStorage, so it resolves the
 * right store without making every template function await a lookup.
 */
export const storeName = currentBrandName

export const transporter = nodemailer.createTransport({
  host: 'email-smtp.us-east-1.amazonaws.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.SES_SMTP_USER,
    pass: process.env.SES_SMTP_PASSWORD,
  },
})

export async function getAdminNotificationEmails(): Promise<string> {
  try {
    const rows = await queryMany<{ email: string }>(
      `SELECT u.email FROM admins a
       JOIN users u ON u.id = a.user_id
       WHERE a.is_active = TRUE
         AND a.role IN ('super_admin', 'admin')
         AND u.email IS NOT NULL
       ORDER BY a.role = 'super_admin' DESC`,
      []
    )
    if (rows.length > 0) return rows.map(r => r.email).join(', ')
  } catch {
    /* fall back to ADMIN_EMAIL below */
  }
  // Default is the administrative mailbox on the platform domain, not a personal address.
  return process.env.ADMIN_EMAIL || 'admin@jeffistores.in'
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export interface AnnouncementProduct {
  id: string
  name: string
  slug: string
  price: string
  /** Its options cost differently: the mail says "From …". */
  price_varies?: boolean
  /** The pack it is sold by, where no single piece can be bought: "… / box". */
  pack?: string | null
  short_description: string | null
  primary_image_url?: string | null
}

export type ReturnEmailEvent = 'requested_admin' | 'approved' | 'rejected' | 'received' | 'replacement_created' | 'closed_unpaid'
