'use client'

import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { Card } from '../_components/Card'
import { fieldInput, fieldLabel, ghostBtn, primaryBtn, secondaryBtn } from '../../onboard/ui'

export interface BankState {
  last4: string | null
  ifsc: string | null
  holderName: string | null
  verifiedName: string | null
  verificationStatus: string | null
  verificationRef: string | null
  hasRouteAccount: boolean
  upiId: string | null
}

// Same shape check as the bank endpoints (lib/payments/bank-verify.ts).
const UPI_ID_RE = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/

// i18n-keys: controller.ecom.payouts.state.*
const STATE: Record<string, { label: string; tone: string; blurb: string }> = {
  verified: { label: 'payouts.state.verified', tone: 'org-sage org-sage-text border-border-default', blurb: 'payouts.state.verifiedBlurb' },
  unverified: { label: 'payouts.state.unverified', tone: 'org-gold-soft org-gold-text border-border-default', blurb: 'payouts.state.unverifiedBlurb' },
  failed: { label: 'payouts.state.failed', tone: 'org-rose org-burgundy-text border-border-default', blurb: 'payouts.state.failedBlurb' },
}

/** `tenant`: the store the page shows, named to the bank endpoints so they change its bank; `store`: its name, shown
 *  when the owner has more than one business. */
export default function PayoutsClient({ initial, hasStore, tenant, store = null }: { initial: BankState | null; hasStore: boolean; tenant?: string; store?: string | null }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const id = useId()
  const [bank, setBank] = useState<BankState | null>(initial)
  const [editing, setEditing] = useState(!initial)
  const [accountNumber, setAccountNumber] = useState('')
  const [confirmNumber, setConfirmNumber] = useState('')
  const [ifsc, setIfsc] = useState(initial?.ifsc ?? '')
  const [holderName, setHolderName] = useState(initial?.holderName ?? '')
  const [upiId, setUpiId] = useState(initial?.upiId ?? '')
  const [editingUpi, setEditingUpi] = useState(false)
  const [upiDraft, setUpiDraft] = useState(initial?.upiId ?? '')
  const [busy, setBusy] = useState(false)

  const status = bank?.verificationStatus ?? 'unverified'
  const meta = STATE[status] ?? STATE.unverified
  const mismatch = confirmNumber.length > 0 && accountNumber !== confirmNumber
  const upiOk = !upiId || UPI_ID_RE.test(upiId)
  const canSubmit = accountNumber.length >= 9 && !mismatch && ifsc.length === 11 && holderName.trim().length > 0 && upiOk
  const upiDraftOk = !upiDraft || UPI_ID_RE.test(upiDraft)
  const forStore = tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''
  const whose = store && <p className="mb-2 break-words text-xs text-foreground-muted">{t('payouts.forStore', { store })}</p>

  // UPI ID alone, without re-entering the account number.
  async function saveUpi() {
    setBusy(true)
    try {
      const res = await fetch(`/api/ecom/bank/upi${forStore}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upiId: upiDraft.trim() || null }),
      })
      const data = await res.json()
      if (!res.ok) showToast(data.error || t('payouts.upiSaveFailed'), 'error')
      else {
        setUpiId(upiDraft.trim())
        setBank(b => (b ? { ...b, upiId: upiDraft.trim() || null } : b))
        setEditingUpi(false)
        showToast(upiDraft.trim() ? t('payouts.upiSaved') : t('payouts.upiRemoved'), 'success')
      }
    } catch {
      showToast(t('payouts.network'), 'error')
    }
    setBusy(false)
  }

  async function submit() {
    setBusy(true)
    try {
      const res = await fetch(`/api/ecom/bank/verify${forStore}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountNumber, ifsc: ifsc.toUpperCase(), holderName, upiId: upiId.trim() || undefined }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.reason || data.error || t('payouts.saveFailed'), 'error')
      } else {
        setBank({
          last4: accountNumber.slice(-4),
          ifsc: ifsc.toUpperCase(),
          holderName,
          verifiedName: data.verifiedName ?? null,
          verificationStatus: data.status ?? 'unverified',
          verificationRef: null,
          hasRouteAccount: !!data.pushedToRoute,
          upiId: upiId.trim() || null,
        })
        setUpiDraft(upiId.trim())
        showToast(data.pushedToRoute ? t('payouts.updated') : t('payouts.savedLater'), 'success')
        setEditing(false)
        setAccountNumber('')
        setConfirmNumber('')
      }
    } catch {
      showToast(t('payouts.network'), 'error')
    }
    setBusy(false)
  }

  const field = (key: string, label: string, input: ReactNode, error?: ReactNode) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={fieldLabel}>{label}</label>
      {input}
      {error}
    </div>
  )

  return (
    <>
      {bank && !editing && (
        <Card
          title={t('payouts.account')}
          action={<span className={`max-w-full shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${meta.tone}`}>{t(meta.label)}</span>}
        >
          {whose}
          <p className="break-all text-sm text-foreground font-mono">
            ••••{bank.last4} · {bank.ifsc}
          </p>
          <p className="break-words text-sm text-foreground-muted">{bank.verifiedName || bank.holderName}</p>
          <p className="text-xs text-foreground-muted mt-3">{t(meta.blurb)}</p>
          <button onClick={() => setEditing(true)} className={`${secondaryBtn} mt-4`}>
            {status === 'failed' ? t('payouts.correct') : t('payouts.change')}
          </button>

          <div className="mt-5 border-t border-border-default pt-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{t('payouts.upiId')}</p>
                {!editingUpi && (
                  <p className="text-sm text-foreground-muted mt-1 font-mono break-all">{bank.upiId || t('payouts.notAdded')}</p>
                )}
              </div>
              {!editingUpi && (
                <button
                  onClick={() => {
                    setUpiDraft(bank.upiId ?? '')
                    setEditingUpi(true)
                  }}
                  className={`${secondaryBtn} shrink-0`}
                >
                  {bank.upiId ? t('payouts.changeShort') : t('payouts.add')}
                </button>
              )}
            </div>
            {editingUpi ? (
              <div className="mt-2 max-w-md space-y-2">
                <input
                  className={fieldInput}
                  value={upiDraft}
                  placeholder="yourstore@okaxis"
                  aria-label={t('payouts.upiId')}
                  autoCapitalize="none"
                  autoComplete="off"
                  onChange={e => setUpiDraft(e.target.value.trim())}
                />
                {!upiDraftOk && <p className="text-xs org-burgundy-text">{t('payouts.upiHint')}</p>}
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy || !upiDraftOk} onClick={saveUpi} className={primaryBtn}>
                    {busy ? t('payouts.saving') : t('payouts.save')}
                  </button>
                  <button onClick={() => setEditingUpi(false)} className={ghostBtn}>
                    {t('payouts.cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-foreground-muted mt-2">{t('payouts.upiNote')}</p>
            )}
          </div>
        </Card>
      )}

      {editing && (
        <Card title={bank ? t('payouts.updateTitle') : t('payouts.addTitle')}>
          {whose}
          <p className="mb-5 text-sm text-foreground-secondary">{hasStore ? t('payouts.why.store') : t('payouts.why.none')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              'acct',
              t('payouts.field.account'),
              <input
                id={`${id}-acct`}
                className={fieldInput}
                value={accountNumber}
                inputMode="numeric"
                autoComplete="off"
                onChange={e => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
              />
            )}
            {field(
              'confirm',
              t('payouts.field.confirm'),
              <input
                id={`${id}-confirm`}
                className={fieldInput}
                value={confirmNumber}
                inputMode="numeric"
                autoComplete="off"
                onChange={e => setConfirmNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
              />,
              mismatch && <p className="text-xs org-burgundy-text mt-1">{t('payouts.mismatch')}</p>
            )}
            {field(
              'ifsc',
              'IFSC',
              <input
                id={`${id}-ifsc`}
                className={fieldInput}
                value={ifsc}
                maxLength={11}
                onChange={e => setIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              />
            )}
            {field(
              'holder',
              t('payouts.field.holder'),
              <input id={`${id}-holder`} className={fieldInput} value={holderName} onChange={e => setHolderName(e.target.value)} />
            )}
            {field(
              'upi',
              t('payouts.field.upiOptional'),
              <input
                id={`${id}-upi`}
                className={fieldInput}
                value={upiId}
                placeholder="yourstore@okaxis"
                autoCapitalize="none"
                autoComplete="off"
                onChange={e => setUpiId(e.target.value.trim())}
              />,
              !upiOk && <p className="text-xs org-burgundy-text mt-1">{t('payouts.upiHint')}</p>
            )}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button disabled={!canSubmit || busy} onClick={submit} className={primaryBtn}>
              {busy ? t('payouts.checking') : t('payouts.saveVerify')}
            </button>
            {bank && (
              <button onClick={() => setEditing(false)} className={ghostBtn}>
                {t('payouts.cancel')}
              </button>
            )}
          </div>
        </Card>
      )}
    </>
  )
}
