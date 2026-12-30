#!/usr/bin/env node
// Shrink-only ratchet: no new India-time assumption in store code ('Asia/Kolkata', +05:30, 330-minute maths, the SQL
// AT TIME ZONE literal, IST labels). Rules, exclusions and the allowlist format are in infra/scripts/lib/store-locale.mjs.
// --prune drops entries whose file no longer offends.
import { main } from './lib/store-locale.mjs'

main('time')
