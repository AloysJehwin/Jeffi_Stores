#!/usr/bin/env node
// Shrink-only ratchet: no new rupee literal in store code (₹, 'INR', 'en-IN', formatINR). Rules, exclusions and the
// allowlist format are in infra/scripts/lib/store-locale.mjs. --prune drops entries whose file no longer offends.
import { main } from './lib/store-locale.mjs'

main('money')
