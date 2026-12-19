import { propertyMetadata, PropertyPage, type Props } from '@/lib/propertyPage'
import { AIRBNB_BASE } from '@/lib/urls'

export const dynamic = 'force-dynamic'
export const generateMetadata = propertyMetadata
// any other kind of property opened here is sent on to its own address
export default function AirbnbPage(props: Props) { return <PropertyPage {...props} base={AIRBNB_BASE} /> }
