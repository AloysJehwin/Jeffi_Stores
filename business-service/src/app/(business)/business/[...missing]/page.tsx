import { notFound } from 'next/navigation'

// An unknown portal address: its 404 renders inside the portal's layout (../not-found.tsx).
export default function MissingPage() {
  notFound()
}
