'use client'

import { useEffect, useMemo, useState } from 'react'

export interface PackageTypeOption {
  value: string
  label: string
}

interface CatalogueType {
  code: string
  name: string
  lengthCm: number
  breadthCm: number
  heightCm: number
}

export const AUTO_PACKAGE_TYPE = 'flat_poly_auto'
// What the form offered before the catalogue; used when the list cannot be loaded.
const STATIC_CODES = [AUTO_PACKAGE_TYPE, 'flat_poly_s', 'flat_poly_m', 'flat_poly_l', 'flat_poly_xl', 'drill_bit_tube', 'drill_bit_set_case', 'corrugated_box', 'long_tube']

// One request shared by every editor on the page; a failure is not kept.
let inflight: Promise<CatalogueType[]> | null = null
function loadCatalogue(): Promise<CatalogueType[]> {
  inflight ??= fetch('/api/admin/products/package-types', { credentials: 'include' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then(d => (Array.isArray(d?.packageTypes) ? (d.packageTypes as CatalogueType[]) : Promise.reject(new Error('bad payload'))))
    .catch(e => {
      inflight = null
      throw e
    })
  return inflight
}

const dim = (n: number) => String(Number(n))

/**
 * Package type choices for a product: Auto first, then the store's active packages ("Name · LxBxH cm"),
 * then any code in `current` the catalogue no longer lists (labelled with labelFor). The old fixed list on a failed load.
 */
export function usePackageTypeOptions(labelFor: (code: string) => string, current: string[] = []): PackageTypeOption[] {
  const [rows, setRows] = useState<CatalogueType[] | null>(null)

  useEffect(() => {
    let live = true
    loadCatalogue().then(
      r => live && setRows(r),
      () => live && setRows(null)
    )
    return () => {
      live = false
    }
  }, [])

  const key = current.join('|')
  return useMemo(() => {
    const out: PackageTypeOption[] = []
    if (rows) {
      out.push({ value: AUTO_PACKAGE_TYPE, label: labelFor(AUTO_PACKAGE_TYPE) })
      for (const r of rows) {
        if (r.code === AUTO_PACKAGE_TYPE) continue
        out.push({ value: r.code, label: `${r.name} · ${dim(r.lengthCm)}x${dim(r.breadthCm)}x${dim(r.heightCm)} cm` })
      }
    } else {
      for (const c of STATIC_CODES) out.push({ value: c, label: labelFor(c) })
    }
    for (const c of current) {
      if (c && !out.some(o => o.value.toLowerCase() === c.toLowerCase())) out.push({ value: c, label: labelFor(c) })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, key, labelFor])
}
