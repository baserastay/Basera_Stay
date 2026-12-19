import { propertyMetadata, PropertyPage, type Props } from '@/lib/propertyPage'
import { HOTEL_BASE } from '@/lib/urls'

export const dynamic = 'force-dynamic'
export const generateMetadata = propertyMetadata
// a farmhouse opened here is sent on to its /farmhouse/<slug> address
export default function HotelPage(props: Props) { return <PropertyPage {...props} base={HOTEL_BASE} /> }
