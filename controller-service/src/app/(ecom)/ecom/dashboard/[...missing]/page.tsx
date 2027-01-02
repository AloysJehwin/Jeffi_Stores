import { notFound } from 'next/navigation'

// An unknown dashboard address: its 404 renders inside the console (../not-found.tsx), with the menu.
export default function MissingDashboardPage() {
  notFound()
}
