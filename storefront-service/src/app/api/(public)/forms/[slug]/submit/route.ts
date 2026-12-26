import { NextRequest, NextResponse } from 'next/server'
import { queryOne, withTransaction } from '@/lib/shared/db'
import { uploadGalleryImage } from '@/lib/shared/s3'
import { PoolClient } from 'pg'
import nodemailer from 'nodemailer'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { currentBrandNameAsync, customerMailFromAsync, storeBaseUrlAsync } from '@/lib/catalog/brand'
import { mailShell } from '@/lib/shared/mail-template'
import { mailFor } from '@/lib/email/recipient'
import { pageLocale } from '@/lib/i18n/page-locale'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { regionFormatters } from '@/lib/i18n/store-formatters'
import { withSign } from '@/components/visitor/prices'

interface CustomField {
  id: string
  label: string
  type: 'text' | 'textarea' | 'image' | 'rating'
  required: boolean
}

interface ReviewForm {
  id: string
  coupon_id: string | null
  is_active: boolean
  custom_fields: CustomField[]
}

interface Coupon {
  id: string
  code: string
  description: string | null
  valid_until: string | null
  discount_type: string
  discount_value: number
}

const transporter = nodemailer.createTransport({
  host: 'email-smtp.us-east-1.amazonaws.com',
  port: 465,
  secure: true,
  auth: { user: process.env.SES_SMTP_USER, pass: process.env.SES_SMTP_PASSWORD },
})

async function couponEmail(coupon: Coupon, email: string, page: string | null) {
  const brand = await currentBrandNameAsync()
  // This store's own site (the tenant's, on a tenant form), not a static platform URL.
  const storeBase = await storeBaseUrlAsync()
  const storeHost = new URL(storeBase).host
  const m = await mailFor('email.forms', { kind: 'customer', email, page })
  // The coupon's amount and end date in the store's currency and zone.
  const region = await getStoreRegion()
  const discount = coupon.discount_type === 'percentage' ? `${coupon.discount_value}%` : withSign(String(coupon.discount_value), region.currency, m.locale)
  const longDate: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
  const until = coupon.valid_until ? new Date(coupon.valid_until) : null
  const validLine = until
    ? `<p class="muted" style="margin:8px 0 0;">${m.t('validUntil', { date: regionFormatters(m.locale, region).date(until, longDate) })}</p>`
    : ''
  const shopUrl = await m.url(`${storeBase}/products`)
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    content: `
      <p>${m.t('greeting')}</p>
      <p>${m.t('intro', { brand })}</p>
      <div class="coupon">
        <p class="muted" style="margin:0 0 4px;">${m.t('discountLine', { discount })}</p>
        <p class="coupon-code">${coupon.code}</p>
        ${coupon.description ? `<p style="font-size:13px;color:#555;margin:8px 0 0;">${coupon.description}</p>` : ''}
        ${validLine}
      </div>
      <div class="cta"><a href="${shopUrl}" class="button">${m.t('shop', { brand })}</a></div>
    `,
    footerLines: [
      `&copy; ${new Date().getFullYear()} ${brand} &bull; <a href="${storeBase}" style="color:#666;">${storeHost}</a>`,
    ],
    extraCss: `
      .coupon { background-color: white; border: 2px dashed #2563eb; border-radius: 8px; padding: 20px 24px; text-align: center; margin: 20px 0; }
      .coupon-code { font-size: 28px; font-weight: 900; letter-spacing: 4px; color: #2563eb; margin: 0; }
    `,
  })
  return { subject: m.t('subject', { brand, code: coupon.code }), html, locale: m.locale }
}

async function post(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const form = await queryOne<ReviewForm>(
    'SELECT id, coupon_id, is_active, custom_fields FROM review_forms WHERE slug = $1',
    [slug]
  )
  if (!form) return NextResponse.json({ error: 'Form not found' }, { status: 404 })
  if (!form.is_active)
    return NextResponse.json({ error: 'This form is no longer accepting submissions' }, { status: 410 })

  let formData: FormData
  try {
    formData = await request.formData()
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: 'Invalid form data' }, { status: 400 })
  }

  const email = ((formData.get('email') as string) || '').trim().toLowerCase()
  const file = formData.get('screenshot') as File | null
  const customFields: CustomField[] = form.custom_fields || []

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 })
  }
  if (!file || !file.type.startsWith('image/')) {
    return NextResponse.json({ error: 'A screenshot image is required' }, { status: 400 })
  }
  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: 'Screenshot must be under 5MB' }, { status: 400 })
  }

  for (const field of customFields) {
    if (field.required) {
      const val = formData.get(`field_${field.id}`)
      if (!val || (typeof val === 'string' && !val.trim())) {
        return NextResponse.json({ error: `"${field.label}" is required` }, { status: 400 })
      }
    }
  }

  const existing = await queryOne('SELECT id FROM review_form_submissions WHERE form_id = $1 AND email = $2', [
    form.id,
    email,
  ])
  if (existing)
    return NextResponse.json({ error: 'This email has already submitted a review for this form' }, { status: 409 })

  const screenshotBuffer = Buffer.from(await file.arrayBuffer())
  let screenshotUrl: string
  try {
    const uploaded = await uploadGalleryImage(screenshotBuffer, `review-${form.id}-${Date.now()}`)
    screenshotUrl = uploaded.url
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: 'Failed to upload screenshot, please try again' }, { status: 500 })
  }

  const extraFields: Record<string, string> = {}
  for (const field of customFields) {
    const raw = formData.get(`field_${field.id}`)
    if (!raw) continue
    if (field.type === 'image' && raw instanceof File && raw.size > 0) {
      try {
        const buf = Buffer.from(await raw.arrayBuffer())
        const up = await uploadGalleryImage(buf, `review-field-${form.id}-${field.id}-${Date.now()}`)
        extraFields[field.id] = up.url
      } catch (err) {
        console.error('[route]', err)
        extraFields[field.id] = ''
      }
    } else if (typeof raw === 'string') {
      extraFields[field.id] = raw
    }
  }

  let coupon: Coupon | null = null
  if (form.coupon_id) {
    coupon = await queryOne<Coupon>(
      'SELECT id, code, description, valid_until, discount_type, discount_value FROM coupons WHERE id = $1',
      [form.coupon_id]
    )
  }

  await withTransaction(async (client: PoolClient) => {
    await client.query(
      `INSERT INTO review_form_submissions (form_id, email, screenshot_url, coupon_code, extra_fields, status)
       VALUES ($1,$2,$3,$4,$5,'pending')`,
      [form.id, email, screenshotUrl, coupon?.code || null, JSON.stringify(extraFields)]
    )
    await client.query('UPDATE review_forms SET submissions_count = submissions_count + 1 WHERE id = $1', [form.id])
  })

  if (coupon) {
    try {
      const { subject, html, locale } = await couponEmail(coupon, email, await pageLocale(request))
      const from = await customerMailFromAsync()
      await sendAuditedMail({ from, to: email, subject, html, kind: 'form_submission', locale })
    } catch (err) {
      console.error('[route]', err)
    }
  }

  return NextResponse.json({
    success: true,
    couponCode: coupon?.code || null,
    couponDescription: coupon?.description || null,
    validUntil: coupon?.valid_until || null,
    discountType: coupon?.discount_type || null,
    discountValue: coupon?.discount_value || null,
  })
}

export const POST = withApiErrors(post)
