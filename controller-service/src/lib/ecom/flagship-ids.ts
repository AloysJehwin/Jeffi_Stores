// How Jeffi Stores (the flagship tenant) shows up in the cluster: its own namespace, and Deployments labelled jeffi.io/tenant=jeffi-stores.

/** The flagship's tenants.slug. */
export const FLAGSHIP_SLUG = 'platform'
/** jeffi.io/tenant on its Deployments and pods. */
export const FLAGSHIP_TENANT_LABEL = 'jeffi-stores'

export const flagshipNamespace = () => process.env.FLAGSHIP_NAMESPACE?.trim() || 'jeffi'
/** Where its wildcard certificate lives. */
export const flagshipEdgeNamespace = () => process.env.FLAGSHIP_EDGE_NAMESPACE?.trim() || 'jeffi-edge'
