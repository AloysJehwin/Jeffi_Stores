import 'server-only'
import { cache } from 'react'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadActivity, loadAttention, loadInfra, loadRevenue, loadStores, loadTopStores, loadUsage } from '@controller/lib/overviews/controller-home'

// Per-request memo, so the KPI row and the section cards share one run of each loader.
export const getStores = cache((from: string, to: string) => loadStores(controlPlanePool(), { from, to }))
export const getRevenue = cache((from: string, to: string) => loadRevenue(controlPlanePool(), { from, to }))
export const getUsage = cache((from: string, to: string) => loadUsage(controlPlanePool(), { from, to }))
export const getTopStores = cache((from: string, to: string) => loadTopStores(controlPlanePool(), { from, to }))
export const getAttention = cache(() => loadAttention(controlPlanePool()))
export const getInfra = cache(() => loadInfra(controlPlanePool()))
export const getActivity = cache((from: string, to: string) => loadActivity(controlPlanePool(), 12, { from, to }))
