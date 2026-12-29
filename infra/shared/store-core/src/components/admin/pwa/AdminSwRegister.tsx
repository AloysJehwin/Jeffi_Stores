'use client'

import { useEffect } from 'react'

// Production builds only (or NEXT_PUBLIC_ADMIN_SW=1), and never inside the iframes the admin previews the store in.
export default function AdminSwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ADMIN_SW !== '1') return
    if (!('serviceWorker' in navigator) || window.self !== window.top) return
    const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
    if (document.readyState === 'complete') register()
    else {
      window.addEventListener('load', register, { once: true })
      return () => window.removeEventListener('load', register)
    }
  }, [])
  return null
}
