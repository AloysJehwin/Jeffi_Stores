import { recordId } from '@/lib/admin/record-id'
import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne, queryMany, queryCount } from '@/lib/shared/db'
import CouponForm from '../../CouponForm'
import CouponEligibleUsersClient from './CouponEligibleUsersClient'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import { Badge, Card, FormPage, PageHeader } from '@/components/admin/kit'
import { updateCoupon } from './actions'
import { initialDraftLock } from '@/lib/admin/draft-locks'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { hasScope } from '@/lib/auth/scopes'
import { draftBehind, draftsOf, getDraftRow } from '@/lib/admin/draft-branches'
import { couponDrafts } from '@/lib/catalog/coupon-draft'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isWallTime, zonedWall } from '../../_lib/store-clock'
import DraftBehindBanner from '@/components/admin/drafts/DraftBehindBanner'
import MergeOnLoad from '@/components/admin/drafts/MergeOnLoad'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'

interface Coupon {
  id: string
  code: string
  description: string | null
  discount_type: string
  discount_value: number
  min_purchase_amount: number | null
  max_discount_amount: number | null
  usage_limit: number | null
  usage_limit_per_user: number | null
  valid_from: string | null
  valid_until: string | null
  is_active: boolean
  is_draft: boolean
  auto_generated: boolean
  generated_for_user_id: string | null
  generated_for_campaign: string | null
}

function toDatetimeLocal(val: string | null, timeZone: string) {
  if (!val) return ''
  // The form shows the store's clock. A draft's bare time is UTC, as couponContentOf writes it.
  return zonedWall(timeZone, isWallTime(val) ? `${val}Z` : val)
}

export default async function EditCouponPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | undefined }>
}) {
  const id = recordId((await params).id)
  const resolvedSearchParams = await searchParams
  const coupon = await queryOne<Coupon>('SELECT * FROM coupons WHERE id = $1', [id])
  if (!coupon) notFound()

  const host = await getHost()
  const back = resolvedSearchParams?.back
  const merge = resolvedSearchParams?.merge
  const backUrl = back && back.startsWith('/admin/coupons') ? back : '/admin/coupons'
  const USERS_PAGE_SIZE = 10
  const usersPage = Math.max(1, parseInt(resolvedSearchParams.usersPage || '1', 10))
  const usersOffset = (usersPage - 1) * USERS_PAGE_SIZE

  const isPersonal = coupon.auto_generated && coupon.generated_for_user_id
  const isCampaign = coupon.auto_generated && !!coupon.generated_for_campaign && !coupon.generated_for_user_id

  // Count users assigned via coupon_eligible_users (mailer-assigned)
  const mailerEligibleCount = await queryCount(`SELECT COUNT(*) FROM coupon_eligible_users WHERE coupon_id = $1`, [
    coupon.id,
  ])
  const hasMailerEligible = mailerEligibleCount > 0

  const [eligibleUsers, usersTotal] = isPersonal
    ? [
        await queryMany<{
          id: string
          email: string
          first_name: string | null
          last_name: string | null
          times_used: number
        }>(
          `SELECT u.id, u.email, u.first_name, u.last_name,
             COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id = $1 AND cu.user_id = u.id), 0)::int AS times_used
           FROM users u WHERE u.id = $2`,
          [coupon.id, coupon.generated_for_user_id]
        ),
        1,
      ]
    : isCampaign
      ? await Promise.all([
          queryMany<{
            id: string
            email: string
            first_name: string | null
            last_name: string | null
            times_used: number
          }>(
            `SELECT u.id, u.email, u.first_name, u.last_name,
             COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id = $1 AND cu.user_id = u.id), 0)::int AS times_used
           FROM email_campaigns_sent ecs
           JOIN users u ON u.id = ecs.user_id
           WHERE ecs.campaign_kind = $2
           ORDER BY ecs.sent_at DESC
           LIMIT $3 OFFSET $4`,
            [coupon.id, coupon.generated_for_campaign, USERS_PAGE_SIZE, usersOffset]
          ),
          queryCount(`SELECT COUNT(DISTINCT user_id) FROM email_campaigns_sent WHERE campaign_kind = $1`, [
            coupon.generated_for_campaign,
          ]),
        ])
      : hasMailerEligible
        ? await Promise.all([
            queryMany<{
              id: string
              email: string
              first_name: string | null
              last_name: string | null
              times_used: number
            }>(
              `SELECT u.id, u.email, u.first_name, u.last_name,
             COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id = $1 AND cu.user_id = u.id), 0)::int AS times_used
           FROM coupon_eligible_users ceu
           JOIN users u ON u.id = ceu.user_id
           WHERE ceu.coupon_id = $1
           ORDER BY ceu.added_at DESC
           LIMIT $2 OFFSET $3`,
              [coupon.id, USERS_PAGE_SIZE, usersOffset]
            ),
            queryCount(`SELECT COUNT(*) FROM coupon_eligible_users WHERE coupon_id = $1`, [coupon.id]),
          ])
        : await Promise.all([
            queryMany<{
              id: string
              email: string
              first_name: string | null
              last_name: string | null
              times_used: number
            }>(
              `SELECT u.id, u.email, u.first_name, u.last_name,
             COALESCE((SELECT COUNT(*) FROM coupon_usage cu WHERE cu.coupon_id = $1 AND cu.user_id = u.id), 0)::int AS times_used
           FROM users u
           WHERE u.is_active = TRUE AND u.is_guest = FALSE AND u.email IS NOT NULL
           ORDER BY u.first_name ASC
           LIMIT $2 OFFSET $3`,
              [coupon.id, USERS_PAGE_SIZE, usersOffset]
            ),
            queryCount(
              `SELECT COUNT(*) FROM users WHERE is_active = TRUE AND is_guest = FALSE AND email IS NOT NULL`,
              []
            ),
          ])

  // Editing ALWAYS goes through a draft (?draft=<id>). Without one, open the admin's own draft; otherwise ask whether
  // to start one, as the lists do. Who may not write sees the coupon's page.
  let draftRow = resolvedSearchParams.draft ? await getDraftRow(couponDrafts, resolvedSearchParams.draft) : null
  if (draftRow && draftRow.coupon_id !== coupon.id) draftRow = null
  const isDraft = !!draftRow
  if (!isDraft) {
    const session = await getAdminSession()
    const mine = session ? (await draftsOf(couponDrafts, id)).find(d => d.authorId === session.adminId) : null
    if (mine) redirect(ap(`/admin/coupons/${id}/edit?${new URLSearchParams({ ...(back ? { back } : {}), draft: mine.id })}`, host))
    if (!session || !hasScope(session.role, session.scopes, 'coupons:write'))
      redirect(ap(`/admin/coupons/${id}/view${back ? `?back=${encodeURIComponent(backUrl)}` : ''}`, host))
    return <DraftConfirmModal entity="coupons" productId={id} productName={coupon.code} productSku={null} existingDraftId={null} backUrl={backUrl} />
  }
  const df = (draftRow?.fields || {}) as any
  const zone = (await getStoreRegion()).timeZone
  const lockId = draftRow!.id as string
  const [behind, siblings] = await Promise.all([draftBehind(couponDrafts, lockId), draftsOf(couponDrafts, id).then(d => d.length - 1)])

  const initialLock = await initialDraftLock('coupon', lockId)
  const editHref = `/admin/coupons/${id}/edit?draft=${lockId}`
  const t = await getTranslations('admin.commerce')

  return (
    <MobileEditBlock>
      <FormPage
        header={
          <PageHeader
            back={{ href: ap(backUrl, host), label: t('coupons.title') }}
            title={isDraft ? (draftRow!.title ? t('coupons.edit.draftNamed', { title: draftRow!.title }) : t('coupons.edit.draft')) : t('coupons.edit.title')}
            description={<span className="font-mono"><Ltr>{coupon.code}</Ltr></span>}
            badges={isDraft && <Badge tone="amber">{t('coupons.form.draftPending')}</Badge>}
          />
        }
      >
        <RecordTabs translations={!coupon.auto_generated && <TranslationsPanel entity="coupon" id={coupon.id} />}>
          {merge === '1' && (
            <MergeOnLoad
              publishPath={`/api/admin/coupons/${id}/publish?draft=${lockId}`}
              doneHref={ap('/admin/coupons', host)}
              closeHref={ap(editHref, host)}
            />
          )}
          <DraftBehindBanner info={behind} siblings={siblings} noun={t('coupons.noun')} />
          <CouponForm
            initialLock={initialLock}
            lockId={lockId}
            action={updateCoupon.bind(null, id, lockId)}
            couponId={id}
            published={!coupon.is_draft}
            submitLabel={isDraft ? undefined : t('coupons.form.saveChanges')}
            isDraft={isDraft}
            backUrl={backUrl}
            discardAction={isDraft ? updateCoupon.bind(null, id, lockId) : undefined}
            defaultValues={{
              code: df.code ?? coupon.code,
              discount_type: df.discount_type ?? coupon.discount_type,
              discount_value: df.discount_value ?? coupon.discount_value,
              min_purchase_amount: df.min_purchase_amount ?? coupon.min_purchase_amount,
              max_discount_amount: df.max_discount_amount ?? coupon.max_discount_amount,
              usage_limit: df.usage_limit ?? coupon.usage_limit,
              usage_limit_per_user: df.usage_limit_per_user ?? coupon.usage_limit_per_user,
              valid_from: toDatetimeLocal(df.valid_from ?? coupon.valid_from, zone),
              valid_until: toDatetimeLocal(df.valid_until ?? coupon.valid_until, zone),
              description: df.description ?? coupon.description,
              is_active: df.is_active ?? coupon.is_active,
            }}
          />

          <Card
            title={t('coupons.eligible.title')}
            hint={
              isPersonal
                ? t('coupons.edit.personalHint')
                : isCampaign
                  ? t('coupons.edit.campaignHint', { count: usersTotal })
                  : hasMailerEligible
                    ? t('coupons.edit.mailerHint', { count: usersTotal })
                    : t('coupons.edit.openHint', { count: usersTotal })
            }
            action={
              <div className="flex flex-wrap gap-1.5">
                {!coupon.auto_generated && !hasMailerEligible && <Badge tone="blue">{t('coupons.userPicker.allUsers')}</Badge>}
                {hasMailerEligible && !coupon.auto_generated && <Badge tone="amber">{t('coupons.edit.mailerAssigned')}</Badge>}
                {coupon.generated_for_campaign && <Badge tone="blue">{coupon.generated_for_campaign}</Badge>}
              </div>
            }
            flush
          >
            {/* Interactive remove/add table — client component */}
            <CouponEligibleUsersClient
              couponId={coupon.id}
              initialUsers={eligibleUsers}
              canRemove={!isPersonal && !isCampaign}
              canAdd={!isPersonal && !isCampaign}
              allUsersMode={!isPersonal && !isCampaign && !hasMailerEligible}
              page={usersPage}
              total={isPersonal ? eligibleUsers.length : usersTotal}
            />

          </Card>
        </RecordTabs>
      </FormPage>
    </MobileEditBlock>
  )
}
