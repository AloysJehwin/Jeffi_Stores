// What the Wallet page posts to /api/ecom/wallet/topup/create-order: the amount, in the currency the route charges
// (the page and the route read the same terms, wallet-currency.ts topupTerms). Rupees go as amountInr.
export const topupBody = (amount: number, own: { currency: string } | null | undefined) => (own ? { amount, currency: own.currency } : { amountInr: amount })
