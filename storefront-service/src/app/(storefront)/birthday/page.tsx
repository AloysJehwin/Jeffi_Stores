'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import DatePicker from '@/components/ui/DatePicker'
import { isValidDob } from '@/lib/shared/format'
import { BirthdayFormSkeleton } from './BirthdaySkeleton'

type Stage = 'loading' | 'form' | 'saved' | 'already' | 'error'

const CARD = 'bg-surface-elevated rounded-2xl shadow-sm border border-border-default p-6 max-md:p-4 sm:p-8 max-w-sm w-full text-center'

export default function BirthdayPage() {
  const t = useTranslations('storefront.birthday')
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  const [stage, setStage] = useState<Stage>('loading')
  const [error, setError] = useState('')
  const [firstName, setFirstName] = useState<string | null>(null)
  const [dob, setDob] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!token) {
      setError(t('missingCode'))
      setStage('error')
      return
    }
    fetch(`/api/user/birthday?token=${encodeURIComponent(token)}`)
      .then(async res => {
        const body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(body?.error || t('invalidLink'))
        setFirstName(body.firstName)
        setStage(body.alreadySet ? 'already' : 'form')
      })
      .catch(err => {
        setError(err.message)
        setStage('error')
      })
  }, [token, t])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValidDob(dob) || saving) return
    setSaving(true)
    try {
      const res = await fetch('/api/user/birthday', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, dateOfBirth: dob }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error || t('saveFailed'))
        return
      }
      setStage(body.alreadySet ? 'already' : 'saved')
    } catch {
      setError(t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4">
      {stage === 'loading' ? (
        <BirthdayFormSkeleton className={CARD} />
      ) : stage === 'error' ? (
        <div className={CARD}>
          <p className="text-4xl">🎂</p>
          <h1 className="mt-3 font-semibold text-foreground">{t('cannotUse')}</h1>
          <p className="mt-2 text-sm text-foreground-secondary">{error}</p>
          <Link href="/account" className="mt-5 inline-flex items-center min-h-11 md:min-h-0 text-sm font-medium text-accent-600 hover:text-accent-700">
            {t('addFromAccount')}
          </Link>
        </div>
      ) : stage === 'saved' || stage === 'already' ? (
        <div className={CARD}>
          <p className="text-4xl">🎉</p>
          <h1 className="mt-3 font-semibold text-foreground">
            {stage === 'saved' ? t('thankYou') : t('allSet')}
          </h1>
          <p className="mt-2 text-sm text-foreground-secondary">
            {stage === 'saved' ? t('savedBody') : t('alreadyBody')}
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center justify-center min-h-control md:min-h-0 px-4 py-2 rounded-lg bg-accent-500 text-white text-sm font-medium hover:bg-accent-600"
          >
            {t('continueShopping')}
          </Link>
        </div>
      ) : (
        <form onSubmit={save} className={CARD}>
          <p className="text-4xl">🎂</p>
          <h1 className="mt-3 font-semibold text-foreground">
            {firstName ? t('askNamed', { name: firstName }) : t('ask')}
          </h1>
          <p className="mt-2 text-sm text-foreground-secondary">
            {t('intro')}
          </p>
          <div className="mt-5 text-start">
            <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('dob')}</label>
            <DatePicker
              value={dob}
              onChange={val => {
                setDob(val)
                setError('')
              }}
              max={new Date().toISOString().slice(0, 10)}
              showFormat
              className="w-full"
              aria-label={t('dob')}
              triggerClassName="ui-input h-control px-4 border border-border-secondary rounded-lg bg-surface focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
            />
            {dob.length > 0 && !isValidDob(dob) && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('invalidDob')}</p>
            )}
            {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>
          <button
            type="submit"
            disabled={!isValidDob(dob) || saving}
            className="mt-5 w-full min-h-control md:min-h-0 px-4 py-2.5 max-md:py-2 rounded-lg bg-accent-500 text-white text-sm font-medium hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? t('saving') : t('save')}
          </button>
          <p className="mt-3 text-xs text-foreground-muted">{t('privacy')}</p>
        </form>
      )}
    </div>
  )
}
