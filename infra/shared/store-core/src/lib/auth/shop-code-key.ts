/** Which sign-in a shop code belongs to. */
export type ShopDoor = 'signup' | 'customer' | 'business'

/** The shop's own key for storeOTP and friends: a code sent for one door opens no other, in the shop or beside it. */
export const shopCodeKey = (email: string, door: ShopDoor) => `shop:${door}:${email.toLowerCase()}`
