import type { ProviderPackage } from '@/lib/shipping/providers/types'

/** One parcel for carriers that book a single box: weights add up, boxes stack by height. */
export function aggregatePackages(packages: ProviderPackage[]) {
  const list = packages.length ? packages : [{ weightGrams: 500, lengthCm: 20, breadthCm: 15, heightCm: 10 }]
  const weightGrams = list.reduce((s, p) => s + (Number(p.weightGrams) || 0), 0)
  return {
    weightKg: Math.max(0.1, Math.round(weightGrams / 10) / 100),
    lengthCm: Math.max(1, ...list.map(p => Number(p.lengthCm) || 1)),
    breadthCm: Math.max(1, ...list.map(p => Number(p.breadthCm) || 1)),
    heightCm: Math.max(1, list.reduce((s, p) => s + (Number(p.heightCm) || 1), 0)),
    count: list.length,
  }
}
