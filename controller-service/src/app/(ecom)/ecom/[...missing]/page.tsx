import { notFound } from 'next/navigation'

// An unknown ecom address: its 404 renders inside the ecom layout (../not-found.tsx), not the root one with the store's title.
export default function MissingPage() {
  notFound()
}
