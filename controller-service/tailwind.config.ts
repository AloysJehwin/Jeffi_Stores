import path from 'path'
import type { Config } from 'tailwindcss'
import preset from '../infra/shared/store-core/tailwind.preset'

// The code parts' own default classes (lib/site/code) come from this stylesheet: the studio preview draws them.
const config: Config = {
  presets: [preset],
  content: [
    path.join(__dirname, 'src/**/*.{js,ts,jsx,tsx,mdx}'),
    path.join(__dirname, '../infra/shared/store-core/src/components/**/*.{js,ts,jsx,tsx,mdx}'),
    path.join(__dirname, '../infra/shared/store-core/src/lib/site/code/**/*.{ts,tsx}'),
  ],
}

export default config
