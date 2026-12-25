'use client'

import { useState, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import CouponUserPicker from './CouponUserPicker'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { EMBEDDED_PAGE_SIZE, Pager } from '@/components/admin/kit/pager'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { badgeCls } from '@/components/admin/kit/tones'
import IconButton from '@/components/ui/IconButton'
import Ltr from '@/components/ui/Ltr'

interface EligibleUser {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  times_used: number
}

interface Props {
  couponId: string
  initialUsers: EligibleUser[]
  canRemove: boolean
  canAdd: boolean
  allUsersMode: boolean
  /** ?usersPage the server rendered (10 a page) and the full count. */
  page: number
  total: number
}

export default function CouponEligibleUsersClient({ couponId, initialUsers, canRemove, canAdd, allUsersMode, page, total }: Props) {
  const canWrite = useCanWrite('coupons:write')
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const confirm = useConfirm()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const [paging, startPaging] = useTransition()
  // ?usersPage replaces the rows with that page; the server already returns 10 at a time.
  const setPage = (p: number) => {
    const q = new URLSearchParams(sp.toString())
    if (p > 1) q.set('usersPage', String(p))
    else q.delete('usersPage')
    startPaging(() => router.replace(`${pathname}${q.size ? `?${q}` : ''}`, { scroll: false }))
  }
  const [added, setAdded] = useState<EligibleUser[]>([])
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const addedIds = new Set(added.map(u => u.id))
  const users = [...added, ...initialUsers.filter(u => !addedIds.has(u.id))].filter(u => !removed.has(u.id))
  const [removing, setRemoving] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const existingIds = new Set(users.map(u => u.id))
  const showAdd = canAdd && canWrite
  const showRemove = canRemove && canWrite

  async function handleRemove({ id: userId, email }: EligibleUser) {
    if (!(await confirm({ title: t('coupons.eligible.removeTitle'), message: t('coupons.eligible.removeMessage', { email }), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    setRemoving(userId)
    try {
      const res = await fetch(`/api/admin/coupons/${couponId}/eligible-users`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId }),
      })
      if (res.ok) setRemoved(prev => new Set(prev).add(userId))
    } finally {
      setRemoving(null)
    }
  }

  async function handleAdd(user: { id: string; full_name: string; email: string }) {
    const res = await fetch(`/api/admin/coupons/${couponId}/eligible-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: user.id }),
    })
    if (res.ok) {
      const nameParts = (user.full_name || '').trim().split(' ')
      setRemoved(prev => {
        const n = new Set(prev)
        n.delete(user.id)
        return n
      })
      setAdded(prev => [
        {
          id: user.id,
          email: user.email,
          first_name: nameParts[0] || null,
          last_name: nameParts.slice(1).join(' ') || null,
          times_used: 0,
        },
        ...prev,
      ])
    }
  }

  return (
    <div>
      {showAdd && (
        <div className="px-4 py-3 border-b border-border-default sm:px-5">
          {!showPicker ? (
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="flex items-center gap-1.5 text-sm font-medium text-accent-600 hover:text-accent-700 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              {allUsersMode ? t('coupons.eligible.restrict') : t('coupons.eligible.addUser')}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-foreground-secondary">
                  {allUsersMode
                    ? t('coupons.eligible.restrictWarning')
                    : t('coupons.eligible.searchAndAdd')}
                </p>
                <button
                  type="button"
                  onClick={() => setShowPicker(false)}
                  className="text-xs text-foreground-muted hover:text-foreground"
                >
                  {tc('actions.cancel')}
                </button>
              </div>
              <CouponUserPicker onAdd={handleAdd} existingIds={existingIds} />
            </div>
          )}
        </div>
      )}

      {/* The rows dim while the next page loads. */}
      <ListBusy nav={false} busy={paging}>
      {/* Mobile card list */}
      <div className="md:hidden px-4 pb-3 pt-2 space-y-3">
        {users.length === 0 ? (
          <p className="py-6 text-center text-sm text-foreground-muted">{t('coupons.eligible.noUsers')}</p>
        ) : (
          users.map(u => (
            <div key={u.id} className="rounded-lg border border-border-default bg-surface-elevated p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate" title={`${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || undefined}>
                    {u.first_name || u.last_name ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : '—'}
                  </p>
                  <p className="text-xs text-foreground-muted truncate" title={u.email}><Ltr>{u.email}</Ltr></p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className={badgeCls(u.times_used > 0 ? 'green' : 'muted')}>
                    {u.times_used > 0 ? t('coupons.eligible.timesUsed', { count: u.times_used }) : t('coupons.eligible.notUsed')}
                  </span>
                  {showRemove && (
                    <IconButton icon={Trash2} label={tc('actions.remove')} variant="danger" size="sm" busy={removing === u.id} onClick={() => handleRemove(u)} />
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-secondary">
            <tr>
              <th className="px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wider sm:ps-5">
                {t('coupons.eligible.user')}
              </th>
              <th className="px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wider">
                {t('coupons.eligible.email')}
              </th>
              <th className="px-4 py-3 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wider">
                {t('coupons.eligible.redeemed')}
              </th>
              {showRemove && <th className="px-4 py-3 w-16 sm:pe-5" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {users.map(u => (
              <tr key={u.id} className="hover:bg-surface-secondary/50 transition-colors">
                <td className="px-4 py-3 font-medium text-foreground sm:ps-5">
                  {u.first_name || u.last_name ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : '—'}
                </td>
                <td className="px-4 py-3 text-foreground-secondary"><Ltr>{u.email}</Ltr></td>
                <td className="px-4 py-3">
                  <span className={badgeCls(u.times_used > 0 ? 'green' : 'muted')}>
                    {u.times_used > 0 ? t('coupons.eligible.timesUsed', { count: u.times_used }) : t('coupons.eligible.notUsed')}
                  </span>
                </td>
                {showRemove && (
                  <td className="px-4 py-2 text-end sm:pe-5">
                    <IconButton icon={Trash2} label={tc('actions.remove')} variant="danger" size="sm" busy={removing === u.id} onClick={() => handleRemove(u)} />
                  </td>
                )}
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={showRemove ? 4 : 3} className="px-4 py-6 text-center text-foreground-muted text-sm">
                  {t('coupons.eligible.noUsers')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </ListBusy>
      <Pager
        className="px-4 pb-3 sm:px-5"
        noun={t('coupons.eligible.usersNoun')}
        control={{ page, pageSize: EMBEDDED_PAGE_SIZE, total, hasNext: page * EMBEDDED_PAGE_SIZE < total, loading: paging, setPage }}
      />
    </div>
  )
}
