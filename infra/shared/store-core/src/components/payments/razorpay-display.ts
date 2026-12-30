// Razorpay Checkout `config.display` presets. A screen that shows its own UPI section hides UPI inside
// Checkout so the method never appears twice; subscriptions use Checkout's UPI Autopay as the UPI section.

export interface RazorpayDisplayConfig {
  display: {
    blocks?: Record<string, { name: string; instruments: { method: string; flows?: string[] }[] }>
    sequence?: string[]
    hide?: { method: string }[]
    preferences?: { show_default_blocks: boolean }
  }
}

/**
 * Hides methods inside Checkout; undefined when nothing is hidden. Once Razorpay activates bank transfer on an
 * account it shows in every Checkout, so a screen that does not offer it hides it.
 */
export function razorpayDisplayConfig({ hideUpi, hideBankTransfer }: { hideUpi: boolean; hideBankTransfer?: boolean }): RazorpayDisplayConfig | undefined {
  const hide = [...(hideUpi ? [{ method: 'upi' }] : []), ...(hideBankTransfer ? [{ method: 'bank_transfer' }] : [])]
  return hide.length ? { display: { hide, preferences: { show_default_blocks: true } } } : undefined
}

/** Only a "UPI Autopay" block (recurring UPI mandate) for subscription checkouts. */
export function upiAutopayDisplayConfig(): RazorpayDisplayConfig {
  return {
    display: {
      blocks: { upi: { name: 'UPI Autopay', instruments: [{ method: 'upi' }] } },
      sequence: ['block.upi'],
      preferences: { show_default_blocks: false },
    },
  }
}

/** Cards alone: a payer outside India has no UPI, net banking or Indian wallet. */
export function cardDisplayConfig(): RazorpayDisplayConfig {
  return {
    display: {
      blocks: { card: { name: 'Card', instruments: [{ method: 'card' }] } },
      sequence: ['block.card'],
      preferences: { show_default_blocks: false },
    },
  }
}

/** Cards, net banking, wallets, EMI — everything but UPI. */
export function otherDisplayConfig(): RazorpayDisplayConfig {
  return razorpayDisplayConfig({ hideUpi: true })!
}
