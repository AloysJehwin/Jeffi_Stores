'use client'

import { useEffect, useState } from 'react'
import { localeDir, asLocale } from '@jeffi/i18n'
import { faultRef, reportFault } from '@/lib/client/fault-report'
import { FAULT_EN, fill, faultLocale, loadFaultTexts, type FaultTexts } from '@/lib/client/fault-texts'
import { isReleaseSkew, RELOAD_KEPT, reloadFor } from '@/lib/client/release-skew'
import { goBack } from './FaultScreen'

// Every app's global-error.tsx: the root layout itself failed, so this draws the whole document without the app's
// providers or style sheet (either may be what failed). Plain inline styles, light and dark; the words come in a moment
// after the first paint (fault-texts), the reference and the two buttons are there from the start.

const CSS = `
.gf{--bg:#f7f7f8;--card:#fff;--fg:#18181b;--muted:#6b7280;--line:#e5e7eb;--accent:#2563eb}
@media (prefers-color-scheme:dark){.gf{--bg:#0b0b0f;--card:#17171c;--fg:#f4f4f5;--muted:#a1a1aa;--line:#2a2a31;--accent:#3b82f6}}
.gf{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;padding:16px;box-sizing:border-box}
.gf-card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px;text-align:center}
.gf h1{font-size:18px;margin:12px 0 6px;font-weight:600}
.gf p{margin:0;color:var(--muted)}
.gf-row{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:20px}
.gf button{height:32px;padding:0 16px;border-radius:8px;font:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.gf .gf-main{background:var(--accent);color:#fff;border:0;font-weight:500}
.gf .gf-quiet{background:transparent;color:var(--fg);border:1px solid var(--line)}
.gf-ref{margin-top:20px;font-size:12px;color:var(--muted)}
.gf-ref bdi{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
@media (max-width:767.98px){.gf-card{padding:16px}}
`

export default function GlobalFault({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  const [texts, setTexts] = useState<FaultTexts | null>(null)
  const [locale, setLocale] = useState('en')
  const skew = isReleaseSkew(error)
  const ref = faultRef(error)
  const [reloading, setReloading] = useState(skew)

  useEffect(() => {
    reportFault(error, skew ? 'release' : 'global', ref)
    let alive = true
    const kept = () => setReloading(false)
    window.addEventListener(RELOAD_KEPT, kept)
    if (skew) void reloadFor(error).then(r => alive && setReloading(r))
    const want = faultLocale()
    // Words that do not come (no network) are shown in English, never left out.
    const late = setTimeout(() => alive && setTexts(cur => cur ?? FAULT_EN), 3000)
    void loadFaultTexts(want).then(async found => {
      const got = found ?? (want === 'en' ? null : await loadFaultTexts('en'))
      if (!alive) return
      setLocale(found ? want : 'en')
      setTexts(got ?? FAULT_EN)
    })
    return () => {
      alive = false
      clearTimeout(late)
      window.removeEventListener(RELOAD_KEPT, kept)
    }
  }, [error, skew, ref])

  const word = (key: string) => (texts ? fill(texts[key]) : '')
  const lang = asLocale(locale)
  return (
    <html lang={lang} dir={localeDir(lang)}>
      <body className="gf">
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {reloading ? <div aria-busy="true" /> : <div role="alert" className="gf-card">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <h1 className="ui-heading">{word(skew ? 'updatedTitle' : 'title')}</h1>
          <p>{word(skew ? 'updatedBody' : 'body')}</p>
          <div className="gf-row">
            <button type="button" className="gf-main" onClick={() => window.location.reload()} aria-label={word(skew ? 'reload' : 'retry') || undefined}>
              <span aria-hidden>&#8635;</span>
              {word(skew ? 'reload' : 'retry')}
            </button>
            <button type="button" className="gf-quiet" onClick={goBack} aria-label={word('back') || undefined}>
              <span aria-hidden>{lang === 'ar' ? '\u2192' : '\u2190'}</span>
              {word('back')}
            </button>
          </div>
          <p className="gf-ref">
            {word('reference')} <bdi dir="ltr">{ref}</bdi>
          </p>
        </div>}
      </body>
    </html>
  )
}
