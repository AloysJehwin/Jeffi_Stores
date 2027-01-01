import AppIcon from './AppIcon'

// Decorative: the admin's apps as a board of tiles, the dashboard in the middle.

const TILES = ['Package', 'ShoppingCart', 'Megaphone', 'Boxes', 'LayoutDashboard', 'CreditCard', 'FileText', 'Truck', 'Users']

export default function HeroArt() {
  return (
    <div aria-hidden className="mx-auto grid w-full max-w-[24rem] grid-cols-3 gap-4">
      {TILES.map(name => {
        const middle = name === 'LayoutDashboard'
        return (
          <span
            key={name}
            className={`grid aspect-square place-items-center rounded-3xl border ${middle ? 'org-burgundy-bg border-transparent' : 'border-border-default bg-surface-elevated org-burgundy-text'}`}
          >
            <AppIcon name={name} className={middle ? 'h-9 w-9' : 'h-7 w-7'} />
          </span>
        )
      })}
    </div>
  )
}
