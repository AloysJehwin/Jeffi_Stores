// Endings Route 53 registers only with more about the buyer (an ID number, a birth date, a legal form), which we neither
// collect nor send. Never offered, in search or at purchase.
// https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/domain-register-values-specify.html (Fields for selected
// top-level domains) and https://docs.aws.amazon.com/Route53/latest/APIReference/API_domains_ExtraParam.html (.eu)
const NEEDS_BUYER_DETAILS = new Set(['ca', 'co.uk', 'com.au', 'es', 'eu', 'fi', 'fr', 'it', 'me.uk', 'net.au', 'org.uk', 'ru', 'se', 'sg', 'uk'])

export const needsBuyerDetails = (tld: string) => NEEDS_BUYER_DETAILS.has(tld)
