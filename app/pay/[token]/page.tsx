import type { Metadata } from 'next'
import PayPage from './PayPage'

// Private page: opened with the secret link of one booking ("Make Payment"). Never indexed; the link is not passed on to other sites.
export const metadata: Metadata = {
  title: "Make Payment | Basera Stay's", description: 'Pay for your booking.',
  robots: { index: false, follow: false }, alternates: { canonical: null }, referrer: 'no-referrer',
}
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PayPage token={(await params).token} />
}
