// Campaign and click-id query keys. CloudFront leaves them out of the cache key, so a page must not read them, and a
// listing must not count them as filters (a tagged link to /products is still the unfiltered listing).
const TRACKING_PARAM = /^(?:utm_[a-z0-9_]+|fbclid|gclid|gbraid|wbraid|msclkid)$/

export const isTrackingParam = (key: string): boolean => TRACKING_PARAM.test(key)
