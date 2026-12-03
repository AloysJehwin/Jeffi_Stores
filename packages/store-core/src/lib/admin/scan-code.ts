// Product label QR codes hold a dashboard URL (?scan_pid&scan_vid&scan_sku); line-item entry needs the SKU inside.
export function parseLabelUrl(code: string): { pid: string; vid: string; sku: string } | null {
  if (!/^https?:\/\//i.test(code)) return null
  try {
    const q = new URL(code).searchParams
    const found = { pid: q.get('scan_pid') || '', vid: q.get('scan_vid') || '', sku: q.get('scan_sku') || '' }
    return found.pid || found.sku ? found : null
  } catch {
    return null
  }
}

/** The code to send to /api/admin/scan/resolve. Anything that is not a label URL passes through unchanged. */
export async function toResolvableCode(code: string): Promise<string> {
  const label = parseLabelUrl(code.trim())
  if (!label) return code
  if (label.sku) return label.sku
  try {
    const params = new URLSearchParams({ pid: label.pid, vid: label.vid })
    const res = await fetch(`/api/admin/scan/product?${params}`, { credentials: 'include' })
    const data = res.ok ? await res.json() : null
    return data?.product?.sku || code
  } catch {
    return code
  }
}
