import type { Metadata } from 'next'
import PayPage from './PayPage'

// Private page: opened with the secret link of one booking ("Make Payment"). Never indexed; the link is not passed on to other sites.
const metadata: Metadata = {
  title: "Make Payment | Basera Stay's", description: 'Pay for your booking.',
  robots: { index: false, follow: false }, alternates: { canonical: null }, referrer: 'no-referrer',
}
// the QR as the picture of the link preview in a chat
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  return { ...metadata, openGraph: { title: "Make Payment | Basera Stay's", description: 'Scan the QR code or open the link to pay.', images: [{ url: `/api/v1/bookings/pay/${encodeURIComponent(token)}/qr.png`, alt: 'QR code for payment' }] } }
}
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PayPage token={(await params).token} />
}
