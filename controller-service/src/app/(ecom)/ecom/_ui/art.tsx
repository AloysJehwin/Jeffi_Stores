// The drawn objects of the ecom pages: one flat style, in the page's own colours. Decoration, so never read aloud.
import type { ReactNode } from 'react'

const INK = 'var(--org-action)'
const SOFT = 'var(--org-ink-soft)'
const ORCHID = 'var(--org-accent)'
const PAPER = 'var(--org-frame)'
const MIST = 'var(--org-mist)'
const MINT = '#a9dcc3'
const GREEN = '#2f8f6b'
const CORAL = '#ff8da0'

const line = { strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const

const ART = {
  store: (
    <>
      <rect x="62" y="6" width="78" height="150" rx="13" fill={INK} />
      <rect x="67" y="12" width="68" height="138" rx="8" fill={PAPER} />
      {[0, 1, 2, 3, 4].map(i => (
        <path key={i} d={`M${67 + i * 13.6} 24h13.6v12a6.800 6.800 0 0 1-13.600 0Z`} fill={i % 2 ? '#ffd1de' : ORCHID} />
      ))}
      {[[73, 52], [103, 52], [73, 98], [103, 98]].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="26" height="32" rx="4" fill={MIST} />
      ))}
      <path d="M73 89h18M103 89h14M73 135h14M103 135h18" stroke="#8d8fb0" strokeWidth="3" {...line} />
    </>
  ),
  showcase: (
    <>
      {[INK, GREEN, CORAL, SOFT].map((fill, i) => {
        const x = 34 + (i % 2) * 6
        const y = 118 - i * 25
        return (
          <g key={i}>
            <rect x={x} y={y} width="130" height="23" rx="9" fill={fill} />
            <rect x={x + 92} y={y} width="15" height="23" fill={PAPER} />
            <path d={`M${x + 10} ${y + 12}h70`} stroke={PAPER} strokeWidth="1.600" strokeDasharray="1 6" {...line} />
          </g>
        )
      })}
    </>
  ),
  messages: (
    <>
      <path d="M34 28h88a14 14 0 0 1 14 14v28a14 14 0 0 1-14 14H52L34 100V84a14 14 0 0 1-10-14V42a14 14 0 0 1 10-14Z" fill={INK} />
      <path d="M42 48h66M42 63h42" stroke={PAPER} strokeWidth="5" {...line} />
      <path d="M88 96h74a12 12 0 0 1 12 12v20a12 12 0 0 1-12 12v14l-16-14H88a12 12 0 0 1-12-12v-20a12 12 0 0 1 12-12Z" fill={MINT} />
      <path d="M96 118l8 8 14-15M112 126h2l14-15" stroke="var(--org-mint-deep)" strokeWidth="4.500" {...line} />
    </>
  ),
  documents: (
    <>
      <path d="M56 10h88v136l-8-7-8 7-8-7-8 7-8-7-8 7-8-7-8 7-8-7-8 7-8-7Z" fill="#fff" />
      <path d="M68 28h34M68 50h40M68 64h32M68 78h44M120 50h12M116 64h16M122 78h10" stroke={INK} strokeWidth="3.500" {...line} />
      <path d="M68 94h64" stroke={INK} strokeWidth="1.500" strokeDasharray="3 4" {...line} />
      <path d="M68 110h24" stroke={INK} strokeWidth="5" {...line} />
      <path d="M108 110h24" stroke={ORCHID} strokeWidth="7" {...line} />
    </>
  ),
  domain: (
    <>
      <rect x="14" y="56" width="172" height="48" rx="24" fill={INK} />
      <circle cx="38" cy="80" r="8" fill={CORAL} />
      <text x="56" y="86" fontSize="17" fontWeight="600" fill="#fff">yourbrand.com</text>
    </>
  ),
  server: (
    <>
      {[24, 64, 104].map((y, i) => (
        <g key={y}>
          <rect x="40" y={y} width="120" height="33" rx="7" fill={i === 1 ? SOFT : INK} />
          <circle cx="56" cy={y + 16.5} r="4.500" fill={MINT} />
          <path d={`M104 ${y + 16.5}h42`} stroke={MINT} strokeWidth="3" strokeDasharray="3 5" opacity=".7" />
        </g>
      ))}
    </>
  ),
  parcel: (
    <>
      <polygon points="100,16 172,49 100,82 28,49" fill={SOFT} />
      <polygon points="28,49 100,82 100,150 28,117" fill={INK} />
      <polygon points="172,49 100,82 100,150 172,117" fill="#2a2a33" />
      <polygon points="57,36 71,29.5 143,62.3 129,68.7" fill={CORAL} />
      <polygon points="129,68.7 143,62.3 143,86 129,92.4" fill={CORAL} opacity=".82" />
    </>
  ),
  wallet: (
    <>
      <rect x="28" y="40" width="144" height="96" rx="14" fill={INK} />
      <rect x="44" y="22" width="104" height="40" rx="8" fill={CORAL} />
      <rect x="52" y="30" width="104" height="40" rx="8" fill={MINT} />
      <path d="M28 62h144v60a14 14 0 0 1-14 14H42a14 14 0 0 1-14-14Z" fill={INK} />
      <rect x="128" y="84" width="52" height="30" rx="15" fill={SOFT} />
      <circle cx="144" cy="99" r="6" fill={PAPER} />
    </>
  ),
} satisfies Record<string, ReactNode>

export type ArtKind = keyof typeof ART

export function Art({ kind, className = '' }: { kind: ArtKind; className?: string }) {
  return (
    <svg viewBox="0 0 200 160" aria-hidden className={`block h-auto w-full ${className}`}>
      {ART[kind]}
    </svg>
  )
}
