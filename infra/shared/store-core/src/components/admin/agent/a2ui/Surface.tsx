'use client'

import dynamic from 'next/dynamic'

// The renderer needs the browser (it registers custom elements), so it loads on its own.
const Surface = dynamic(() => import('./A2uiView'), {
  ssr: false,
  loading: () => <span className="block h-4 w-24 animate-pulse rounded bg-surface" aria-hidden="true" />,
})

export default Surface
