import type { Metadata } from 'next'
import GuestIdForm from './GuestIdForm'

// Private page: opened with the secret link of one booking. Never indexed; the link is not passed on to other sites.
export const metadata: Metadata = {
  title: "Guest ID verification | Basera Stay's", description: 'Upload your ID for your stay.',
  robots: { index: false, follow: false }, alternates: { canonical: null }, referrer: 'no-referrer',
}
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <GuestIdForm token={(await params).token} />
}
