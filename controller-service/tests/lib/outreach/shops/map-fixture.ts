import type { MapElement } from '@controller/lib/outreach/shops/open-map'

// Made-up entries in the shape the open map answers in.
let id = 1000
const at = (lat: number, lon: number) => ({ lat, lon })

export const area = (): MapElement => ({ type: 'area', id: 3600000001 })
export const town = (name: string, lat: number, lon: number, place = 'town'): MapElement => ({ type: 'node', id: id++, ...at(lat, lon), tags: { name, place } })
export const shop = (tags: Record<string, string>, o: Partial<MapElement> = {}): MapElement => ({
  type: 'node', id: id++, ...at(11, 77), timestamp: '2026-05-01T10:00:00Z', ...o, tags: { shop: 'clothes', name: `Shop ${id}`, ...tags },
})
